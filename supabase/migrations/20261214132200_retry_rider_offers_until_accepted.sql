alter table public.orders
  add column if not exists delivery_otp_override_reason text,
  add column if not exists delivery_otp_override_by uuid references auth.users(id) on delete set null;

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
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.workflow_status not in ('accepted', 'preparing', 'ready') then
    return jsonb_build_object('status', 'not_dispatchable');
  end if;
  if coalesce(v_order.kitchen_accepted_at, v_order.updated_at) > now() - interval '2 minutes' then
    return jsonb_build_object('status', 'delayed');
  end if;
  if exists (
    select 1 from public.rider_order_offers
    where order_id = p_order_id and state = 'offered' and expires_at > now()
  ) then
    return jsonb_build_object('status', 'already_offered');
  end if;

  select coalesce((value #>> '{}')::integer, 120) into v_timeout
  from public.app_settings where key = 'rider_acceptance_timeout_seconds';
  v_timeout := greatest(30, least(coalesce(v_timeout, 120), 600));

  select p.rider_id into v_rider_id
  from public.rider_presence p
  where p.online and p.updated_at > now() - interval '2 minutes'
    and (select count(*) from public.orders o
      where o.assigned_rider_id = p.rider_id
        and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery')) < 2
    and not exists (
      select 1 from public.rider_order_offers x
      where x.rider_id = p.rider_id and x.state = 'offered' and x.expires_at > now()
    )
  order by
    exists (
      select 1 from public.rider_order_offers x
      where x.order_id = p_order_id and x.rider_id = p.rider_id and x.state = 'declined'
    ),
    (select count(*) from public.rider_order_offers x
      where x.order_id = p_order_id and x.rider_id = p.rider_id),
    case when v_order.delivery_latitude is not null and v_order.delivery_longitude is not null then
      6371 * 2 * asin(sqrt(
        power(sin(radians(p.latitude - v_order.delivery_latitude) / 2), 2) +
        cos(radians(v_order.delivery_latitude)) * cos(radians(p.latitude)) *
        power(sin(radians(p.longitude - v_order.delivery_longitude) / 2), 2)
      )) else 0 end,
    p.updated_at desc
  limit 1 for update of p skip locked;

  if v_rider_id is null then
    insert into public.rider_dispatch_queue(order_id, last_attempt_at, attempts, resolved_at)
    values (p_order_id, now(), 1, null)
    on conflict (order_id) do update
      set last_attempt_at = now(), attempts = public.rider_dispatch_queue.attempts + 1,
          resolved_at = null;
    return jsonb_build_object('status', 'queued');
  end if;

  select coalesce(max(attempt), 0) + 1 into v_attempt
  from public.rider_order_offers where order_id = p_order_id;
  insert into public.rider_order_offers(order_id, rider_id, attempt, expires_at)
  values (p_order_id, v_rider_id, v_attempt, now() + make_interval(secs => v_timeout))
  returning id into v_offer_id;
  update public.rider_dispatch_queue set resolved_at = now() where order_id = p_order_id;
  return jsonb_build_object(
    'status', 'offered', 'offerId', v_offer_id, 'riderId', v_rider_id,
    'orderId', p_order_id, 'orderNumber', v_order.order_number,
    'expiresAt', now() + make_interval(secs => v_timeout)
  );
end;
$$;
