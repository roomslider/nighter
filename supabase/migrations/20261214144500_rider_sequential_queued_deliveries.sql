drop index if exists public.orders_one_active_order_per_rider_idx;

create or replace function public.prevent_concurrent_rider_assignment()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_active_count integer;
  v_waiting_count integer;
  v_delivery_count integer;
  v_has_out_for_delivery boolean;
begin
  if new.assigned_rider_id is null or
     new.workflow_status not in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery') then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.assigned_rider_id::text, 0));
  select count(*),
         count(*) filter (where o.workflow_status in ('accepted', 'preparing', 'ready')),
         count(*) filter (where o.workflow_status in ('picked_up', 'out_for_delivery')),
         coalesce(bool_or(o.workflow_status = 'out_for_delivery'), false)
    into v_active_count, v_waiting_count, v_delivery_count, v_has_out_for_delivery
  from public.orders o
  where o.assigned_rider_id = new.assigned_rider_id
    and o.id <> new.id
    and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery');

  if v_active_count >= 2 or v_delivery_count >= 1 and new.workflow_status in ('picked_up', 'out_for_delivery') then
    raise exception 'Rider already has an active delivery.'
      using errcode = '23505', constraint = 'orders_one_active_order_per_rider_idx';
  end if;

  if new.workflow_status in ('accepted', 'preparing', 'ready') and
     (v_waiting_count >= 1 or
      (v_active_count = 1 and not v_has_out_for_delivery)) then
    raise exception 'Rider already has a queued delivery.'
      using errcode = '23505', constraint = 'orders_one_active_order_per_rider_idx';
  end if;

  if new.workflow_status = 'picked_up' and v_has_out_for_delivery then
    raise exception 'Complete the current delivery before picking up another order.'
      using errcode = '23505', constraint = 'orders_one_active_order_per_rider_idx';
  end if;

  return new;
end;
$$;

create or replace function public.dispatch_next_rider(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_rider_id uuid;
  v_attempt integer;
  v_offer_id uuid;
  v_timeout integer;
  v_offers jsonb := '[]'::jsonb;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.workflow_status not in ('accepted', 'preparing', 'ready') then
    return jsonb_build_object('status', 'not_dispatchable');
  end if;
  if v_order.assigned_rider_id is not null then
    update public.rider_dispatch_queue set resolved_at = now() where order_id = p_order_id;
    return jsonb_build_object('status', 'already_assigned');
  end if;
  if coalesce(v_order.kitchen_accepted_at, v_order.updated_at) > now() - interval '2 minutes' then
    insert into public.rider_dispatch_queue(order_id) values (p_order_id)
    on conflict (order_id) do update set resolved_at = null;
    return jsonb_build_object('status', 'delayed');
  end if;

  select coalesce((value #>> '{}')::integer, 120) into v_timeout
  from public.app_settings where key = 'rider_acceptance_timeout_seconds';
  v_timeout := greatest(30, least(coalesce(v_timeout, 120), 600));

  update public.orders set rider_assignment_mode = 'auto'
  where id = p_order_id and rider_assignment_mode is distinct from 'auto';

  for v_rider_id in
    select s.rider_id
    from public.rider_app_sessions s
    join auth.users u on u.id = s.rider_id
    where s.last_seen_at > now() - interval '90 seconds'
      and u.raw_app_meta_data ->> 'role' = 'rider'
      and (
        (select count(*) from public.orders o
         where o.assigned_rider_id = s.rider_id
           and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery')) = 0
        or (
          (select count(*) from public.orders o
           where o.assigned_rider_id = s.rider_id
             and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery')) = 1
          and exists (
            select 1 from public.orders o
            where o.assigned_rider_id = s.rider_id
              and o.workflow_status = 'out_for_delivery'
          )
        )
      )
      and (
        not exists (
          select 1 from public.orders o
          where o.assigned_rider_id = s.rider_id
            and o.workflow_status = 'out_for_delivery'
        )
        or not exists (
          select 1 from public.rider_order_offers x
          where x.rider_id = s.rider_id and x.order_id <> p_order_id
            and x.state = 'offered' and x.expires_at > now()
        )
      )
      and not exists (
        select 1 from public.rider_order_offers x
        where x.order_id = p_order_id and x.rider_id = s.rider_id
          and x.state = 'offered' and x.expires_at > now()
      )
      and not exists (
        select 1 from public.rider_order_offers x
        where x.order_id = p_order_id and x.rider_id = s.rider_id
          and x.state = 'declined' and x.responded_at > now() - make_interval(secs => v_timeout)
      )
    group by s.rider_id
    order by
      exists (
        select 1 from public.rider_order_offers x
        where x.order_id = p_order_id and x.rider_id = s.rider_id and x.state = 'declined'
      ),
      (select count(*) from public.rider_order_offers x
        where x.order_id = p_order_id and x.rider_id = s.rider_id),
      max(s.last_seen_at) desc
  loop
    select coalesce(max(attempt), 0) + 1 into v_attempt
    from public.rider_order_offers where order_id = p_order_id;
    insert into public.rider_order_offers(order_id, rider_id, attempt, expires_at)
    values (p_order_id, v_rider_id, v_attempt, now() + make_interval(secs => v_timeout))
    on conflict do nothing
    returning id into v_offer_id;
    if v_offer_id is not null then
      v_offers := v_offers || jsonb_build_array(jsonb_build_object(
        'status', 'offered',
        'offerId', v_offer_id,
        'riderId', v_rider_id,
        'orderId', p_order_id,
        'orderNumber', v_order.order_number,
        'expiresAt', now() + make_interval(secs => v_timeout)
      ));
      v_offer_id := null;
    end if;
  end loop;

  if jsonb_array_length(v_offers) > 0 then
    update public.rider_dispatch_queue set resolved_at = now() where order_id = p_order_id;
    return jsonb_build_object('status', 'offered', 'offers', v_offers);
  end if;

  if exists (
    select 1 from public.rider_order_offers
    where order_id = p_order_id and state = 'offered' and expires_at > now()
  ) then
    return jsonb_build_object('status', 'already_offered');
  end if;

  insert into public.rider_dispatch_queue(order_id, last_attempt_at, attempts, resolved_at)
  values (p_order_id, now(), 1, null)
  on conflict (order_id) do update
    set last_attempt_at = now(), attempts = public.rider_dispatch_queue.attempts + 1,
        resolved_at = null;
  return jsonb_build_object('status', 'queued');
end;
$$;

create or replace function public.assign_order_rider(p_order_id uuid, p_rider_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_attempt integer;
  v_offer_id uuid;
  v_active_count integer;
  v_has_out_for_delivery boolean;
begin
  if p_rider_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_rider_id::text, 0));
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.workflow_status not in ('accepted', 'preparing', 'ready') then
    return jsonb_build_object('status', 'not_assignable');
  end if;
  if p_rider_id is not null then
    select count(*), coalesce(bool_or(o.workflow_status = 'out_for_delivery'), false)
      into v_active_count, v_has_out_for_delivery
    from public.orders o
    where o.assigned_rider_id = p_rider_id and o.id <> p_order_id
      and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery');
    if v_active_count > 0 and
       (v_active_count <> 1 or not v_has_out_for_delivery) then
      return jsonb_build_object('status', 'rider_busy');
    end if;
  end if;

  insert into public.rider_dispatch_queue(order_id, resolved_at)
  select distinct x.order_id, null
  from public.rider_order_offers x
  where x.rider_id = p_rider_id and x.order_id <> p_order_id and x.state = 'offered'
  on conflict (order_id) do update set resolved_at = null;
  update public.rider_order_offers set state = 'cancelled', responded_at = now()
  where rider_id = p_rider_id and order_id <> p_order_id and state = 'offered';
  update public.rider_order_offers set state = 'cancelled', responded_at = now()
  where order_id = p_order_id and state = 'offered';
  update public.orders set assigned_rider_id = null,
    rider_assignment_mode = case when p_rider_id is null then 'auto' else 'manual' end,
    updated_at = now()
  where id = p_order_id;

  if p_rider_id is null then
    insert into public.rider_dispatch_queue(order_id) values (p_order_id)
    on conflict (order_id) do update set resolved_at = null;
    return jsonb_build_object('status', 'cleared', 'orderId', p_order_id);
  end if;

  select coalesce(max(attempt), 0) + 1 into v_attempt
  from public.rider_order_offers where order_id = p_order_id;
  insert into public.rider_order_offers(order_id, rider_id, attempt, expires_at)
  values (p_order_id, p_rider_id, v_attempt, now() + interval '120 seconds')
  returning id into v_offer_id;
  update public.rider_dispatch_queue set resolved_at = now() where order_id = p_order_id;
  return jsonb_build_object(
    'status', 'offered', 'orderId', p_order_id, 'orderNumber', v_order.order_number,
    'offerId', v_offer_id, 'riderId', p_rider_id
  );
exception when unique_violation then
  return jsonb_build_object('status', 'rider_busy');
end;
$$;
