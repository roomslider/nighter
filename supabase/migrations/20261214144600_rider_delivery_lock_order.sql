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
  select * into v_offer from public.rider_order_offers where id = p_offer_id;
  if not found or v_offer.rider_id <> p_rider_id or v_offer.state <> 'offered' then
    return jsonb_build_object('status', 'unavailable');
  end if;
  select * into v_order from public.orders where id = v_offer.order_id for update;
  perform pg_advisory_xact_lock(hashtextextended(p_rider_id::text, 0));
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
  v_active_count integer;
  v_has_out_for_delivery boolean;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or v_order.workflow_status not in ('accepted', 'preparing', 'ready') then
    return jsonb_build_object('status', 'not_assignable');
  end if;
  if p_rider_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(p_rider_id::text, 0));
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
