create table if not exists public.rider_app_sessions (
  session_id uuid primary key,
  rider_id uuid not null references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

create index if not exists rider_app_sessions_active_idx
  on public.rider_app_sessions (last_seen_at desc, rider_id);

alter table public.rider_app_sessions enable row level security;
grant select, insert, update, delete on table public.rider_app_sessions to service_role;

drop index if exists public.rider_order_offers_one_open_per_rider_idx;
create unique index if not exists rider_order_offers_one_open_per_rider_order_idx
  on public.rider_order_offers (rider_id, order_id) where state = 'offered';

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
      and not exists (
        select 1 from public.orders o
        where o.assigned_rider_id = s.rider_id
          and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery')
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

create or replace function public.respond_to_rider_offer(p_offer_id uuid, p_rider_id uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_offer public.rider_order_offers%rowtype;
  v_order public.orders%rowtype;
  v_next jsonb;
begin
    perform pg_advisory_xact_lock(hashtextextended(p_rider_id::text, 0));
  select * into v_offer from public.rider_order_offers where id = p_offer_id;
  if not found or v_offer.rider_id <> p_rider_id or v_offer.state <> 'offered' then
    return jsonb_build_object('status', 'unavailable');
  end if;
  select * into v_order from public.orders where id = v_offer.order_id for update;
  select * into v_offer from public.rider_order_offers where id = p_offer_id for update;
  if not found or v_offer.rider_id <> p_rider_id or v_offer.state <> 'offered' then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if v_offer.expires_at <= now() then
    update public.rider_order_offers set state = 'timed_out', responded_at = now() where id = v_offer.id;
    insert into public.rider_dispatch_queue(order_id) values (v_order.id)
    on conflict (order_id) do update set resolved_at = null;
    v_next := public.dispatch_next_rider(v_order.id);
    return jsonb_build_object('status', 'expired', 'next', v_next);
  end if;
  if v_order.workflow_status not in ('accepted', 'preparing', 'ready') then
    update public.rider_order_offers set state = 'cancelled', responded_at = now() where id = v_offer.id;
    return jsonb_build_object('status', 'order_changed');
  end if;
  if v_order.assigned_rider_id is not null then
    update public.rider_order_offers set state = 'cancelled', responded_at = now() where id = v_offer.id;
    return jsonb_build_object('status', 'order_changed');
  end if;

  if p_accept then
    begin
      update public.orders set assigned_rider_id = p_rider_id, updated_at = now()
      where id = v_order.id and workflow_status in ('accepted', 'preparing', 'ready');
    exception when unique_violation then
      update public.rider_order_offers set state = 'declined', responded_at = now() where id = v_offer.id;
      insert into public.rider_dispatch_queue(order_id) values (v_order.id)
      on conflict (order_id) do update set resolved_at = null;
      v_next := public.dispatch_next_rider(v_order.id);
      return jsonb_build_object('status', 'rider_busy', 'next', v_next);
    end;

    update public.rider_order_offers set state = 'accepted', responded_at = now()
    where id = v_offer.id;
    update public.rider_order_offers set state = 'cancelled', responded_at = now()
    where order_id = v_order.id and id <> v_offer.id and state = 'offered';

    insert into public.rider_dispatch_queue(order_id, resolved_at)
    select distinct x.order_id, null
    from public.rider_order_offers x
    where x.rider_id = p_rider_id and x.order_id <> v_order.id and x.state = 'offered'
    on conflict (order_id) do update set resolved_at = null;
    update public.rider_order_offers set state = 'cancelled', responded_at = now()
    where rider_id = p_rider_id and order_id <> v_order.id and state = 'offered';
    update public.rider_dispatch_queue set resolved_at = now() where order_id = v_order.id;
    return jsonb_build_object('status', 'accepted', 'orderId', v_order.id);
  end if;

  update public.rider_order_offers set state = 'declined', responded_at = now() where id = v_offer.id;
  insert into public.rider_dispatch_queue(order_id) values (v_order.id)
  on conflict (order_id) do update set resolved_at = null;
  v_next := public.dispatch_next_rider(v_order.id);
  return jsonb_build_object('status', 'declined', 'next', v_next);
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
begin
  if p_rider_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_rider_id::text, 0));
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.workflow_status not in ('accepted', 'preparing', 'ready') then
    return jsonb_build_object('status', 'not_assignable');
  end if;
  if p_rider_id is not null and exists (
    select 1 from public.orders o where o.assigned_rider_id = p_rider_id and o.id <> p_order_id
      and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery')
  ) then
    return jsonb_build_object('status', 'rider_busy');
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
end;
$$;

create or replace function public.process_rider_dispatch_queue()
returns setof jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_offer record;
  v_result jsonb;
  v_order_id uuid;
  v_order public.orders%rowtype;
begin
  for v_offer in
    select id, order_id, rider_id from public.rider_order_offers
    where state = 'offered' and expires_at <= now()
    order by expires_at
  loop
    select * into v_order from public.orders where id = v_offer.order_id for update;
    select * into v_offer from public.rider_order_offers where id = v_offer.id for update;
    if v_offer.state = 'offered' and v_offer.expires_at <= now() then
      update public.rider_order_offers set state = 'timed_out', responded_at = now() where id = v_offer.id;
      insert into public.rider_dispatch_queue(order_id) values (v_offer.order_id)
      on conflict (order_id) do update set resolved_at = null;
    end if;
  end loop;

  insert into public.rider_dispatch_queue(order_id)
  select o.id from public.orders o
  where o.workflow_status in ('accepted', 'preparing', 'ready')
    and o.assigned_rider_id is null
  on conflict (order_id) do update set resolved_at = null
    where public.rider_dispatch_queue.resolved_at is not null;

  for v_order_id in
    select q.order_id from public.rider_dispatch_queue q
    join public.orders o on o.id = q.order_id
    where o.workflow_status in ('accepted', 'preparing', 'ready') and q.resolved_at is null
    order by q.queued_at
    limit 100
  loop
    v_result := public.dispatch_next_rider(v_order_id);
    if v_result ->> 'status' = 'offered' then
      for v_offer in select value from jsonb_array_elements(v_result -> 'offers')
      loop
        return next v_offer.value;
      end loop;
    elsif v_result ->> 'status' in ('already_offered', 'already_assigned', 'not_dispatchable') then
      update public.rider_dispatch_queue set resolved_at = now() where order_id = v_order_id;
    end if;
  end loop;
  delete from public.rider_app_sessions where last_seen_at < now() - interval '1 day';
  return;
end;
$$;
