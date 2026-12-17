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
  if v_order.workflow_status <> 'ready'
      and coalesce(v_order.kitchen_accepted_at, v_order.updated_at) > now() - interval '2 minutes' then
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
    select p.rider_id
    from public.rider_presence p
    join auth.users u on u.id = p.rider_id
    where p.online
      and p.updated_at > now() - interval '2 minutes'
      and p.latitude is not null
      and p.longitude is not null
      and u.raw_app_meta_data ->> 'role' = 'rider'
      and (
        (select count(*) from public.orders o
         where o.assigned_rider_id = p.rider_id
           and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery')) = 0
        or (
          (select count(*) from public.orders o
           where o.assigned_rider_id = p.rider_id
             and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery')) = 1
          and exists (
            select 1 from public.orders o
            where o.assigned_rider_id = p.rider_id
              and o.workflow_status = 'out_for_delivery'
          )
        )
      )
      and (
        not exists (
          select 1 from public.orders o
          where o.assigned_rider_id = p.rider_id
            and o.workflow_status = 'out_for_delivery'
        )
        or not exists (
          select 1 from public.rider_order_offers x
          where x.rider_id = p.rider_id and x.order_id <> p_order_id
            and x.state = 'offered' and x.expires_at > now()
        )
      )
      and not exists (
        select 1 from public.rider_order_offers x
        where x.order_id = p_order_id and x.rider_id = p.rider_id
          and x.state = 'offered' and x.expires_at > now()
      )
      and not exists (
        select 1 from public.rider_order_offers x
        where x.order_id = p_order_id and x.rider_id = p.rider_id
          and x.state = 'declined' and x.responded_at > now() - make_interval(secs => v_timeout)
      )
    group by p.rider_id
    order by
      exists (
        select 1 from public.rider_order_offers x
        where x.order_id = p_order_id and x.rider_id = p.rider_id and x.state = 'declined'
      ),
      (select count(*) from public.rider_order_offers x
        where x.order_id = p_order_id and x.rider_id = p.rider_id),
      max(p.updated_at) desc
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
