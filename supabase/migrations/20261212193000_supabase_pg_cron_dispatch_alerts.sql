-- Poll the authenticated dispatch handler once per minute using Supabase pg_cron.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

alter table public.rider_order_offers
  add column if not exists reminder_sent_at timestamptz;

insert into public.app_settings(key, value)
values ('admin_alert_interval_seconds', '60'::jsonb)
on conflict (key) do nothing;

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
    and not exists (
      select 1 from public.rider_order_offers x
      where x.order_id = p_order_id and x.rider_id = p.rider_id
        and x.state = 'declined'
    )
  order by case when v_order.delivery_latitude is not null and v_order.delivery_longitude is not null then
    6371 * 2 * asin(sqrt(
      power(sin(radians(p.latitude - v_order.delivery_latitude) / 2), 2) +
      cos(radians(v_order.delivery_latitude)) * cos(radians(p.latitude)) *
      power(sin(radians(p.longitude - v_order.delivery_longitude) / 2), 2)
    )) else 0 end, p.updated_at desc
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

create or replace function public.claim_pending_kitchen_alerts()
returns table (order_id uuid, order_number text)
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  update public.orders
    set kitchen_push_sent_at = now()
    where workflow_status = 'placed'
      and (kitchen_push_sent_at is null or kitchen_push_sent_at <= now() - interval '1 minute')
    returning id, orders.order_number;
$$;

drop function if exists public.claim_unacknowledged_orders();
create function public.claim_unacknowledged_orders()
returns table (order_id uuid, order_number text, delay_seconds integer)
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  with settings as (
    select greatest(60, least(coalesce((value #>> '{}')::integer, 60), 3600)) as alert_interval
    from public.app_settings where key = 'admin_alert_interval_seconds'
  ),
  claim as (
    update public.orders o
      set kitchen_alerted_at = now()
      where o.workflow_status = 'placed'
        and o.created_at <= now() - interval '60 seconds'
        and (o.kitchen_alerted_at is null or o.kitchen_alerted_at <=
          now() - coalesce((select make_interval(secs => alert_interval) from settings), interval '60 seconds'))
      returning o.id, o.order_number, o.created_at
  )
  select claim.id, claim.order_number,
    greatest(0, floor(extract(epoch from now() - claim.created_at))::integer)
  from claim;
$$;

drop function if exists public.claim_waiting_rider_alerts();
create function public.claim_waiting_rider_alerts()
returns table (order_id uuid, order_number text, delay_seconds integer)
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  with settings as (
    select greatest(60, least(coalesce((value #>> '{}')::integer, 60), 3600)) as alert_interval
    from public.app_settings where key = 'admin_alert_interval_seconds'
  ),
  waiting as (
    select o.id, o.order_number, o.kitchen_accepted_at, o.updated_at,
      greatest(0, floor(extract(epoch from now() - coalesce(o.kitchen_accepted_at, o.updated_at)))::integer) as delay
    from public.orders o
    where o.workflow_status in ('accepted', 'preparing', 'ready')
      and o.assigned_rider_id is null
      and coalesce(o.kitchen_accepted_at, o.updated_at) <= now() - interval '2 minutes'
      and (
        exists (
          select 1 from public.rider_order_offers x
          where x.order_id = o.id and x.state = 'timed_out'
        )
        or (
          not exists (
            select 1 from public.rider_order_offers x
            where x.order_id = o.id and x.state in ('offered', 'accepted')
          )
          and (
            exists (
              select 1 from public.rider_dispatch_queue q
              where q.order_id = o.id and q.resolved_at is null
            )
            or o.assigned_rider_id is null
          )
        )
      )
      and (
        o.rider_dispatch_alerted_at is null
        or o.rider_dispatch_alerted_at <= now() -
          coalesce((select make_interval(secs => alert_interval) from settings), interval '60 seconds')
      )
  ),
  claim as (
    update public.orders o set rider_dispatch_alerted_at = now()
    from waiting w
    where o.id = w.id
    returning o.id, o.order_number
  )
  select claim.id, claim.order_number, waiting.delay
  from claim join waiting on waiting.id = claim.id;
$$;

drop function if exists public.claim_overdue_preparation_orders();
create function public.claim_overdue_preparation_orders()
returns table (order_id uuid, order_number text, delay_seconds integer)
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  with settings as (
    select greatest(60, least(coalesce((value #>> '{}')::integer, 60), 3600)) as alert_interval
    from public.app_settings where key = 'admin_alert_interval_seconds'
  ),
  claim as (
    update public.orders o
      set preparation_alerted_at = now()
      where o.workflow_status in ('accepted', 'preparing')
        and o.estimated_ready_at is not null
        and o.estimated_ready_at <= now()
        and (o.preparation_alerted_at is null or o.preparation_alerted_at <=
          now() - coalesce((select make_interval(secs => alert_interval) from settings), interval '60 seconds'))
      returning o.id, o.order_number, o.estimated_ready_at
  )
  select claim.id, claim.order_number,
    greatest(0, floor(extract(epoch from now() - claim.estimated_ready_at))::integer)
  from claim;
$$;

create or replace function public.claim_rider_offer_reminders()
returns table (
  offer_id uuid,
  order_id uuid,
  order_number text,
  rider_id uuid,
  delay_seconds integer
)
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  with claim as (
    update public.rider_order_offers x
      set reminder_sent_at = now()
      from public.orders o
      where o.id = x.order_id
        and o.workflow_status in ('accepted', 'preparing', 'ready')
        and x.state = 'offered'
        and x.expires_at > now()
        and x.offered_at <= now() - interval '1 minute'
        and (x.reminder_sent_at is null or x.reminder_sent_at <= now() - interval '1 minute')
      returning x.id, x.order_id, x.rider_id, x.offered_at
  )
  select claim.id, claim.order_id, o.order_number, claim.rider_id,
    greatest(0, floor(extract(epoch from now() - claim.offered_at))::integer)
  from claim join public.orders o on o.id = claim.order_id;
$$;

revoke all on function public.claim_pending_kitchen_alerts() from public, anon, authenticated;
revoke all on function public.claim_unacknowledged_orders() from public, anon, authenticated;
revoke all on function public.claim_waiting_rider_alerts() from public, anon, authenticated;
revoke all on function public.claim_overdue_preparation_orders() from public, anon, authenticated;
revoke all on function public.claim_rider_offer_reminders() from public, anon, authenticated;
grant execute on function public.claim_pending_kitchen_alerts() to service_role;
grant execute on function public.claim_unacknowledged_orders() to service_role;
grant execute on function public.claim_waiting_rider_alerts() to service_role;
grant execute on function public.claim_overdue_preparation_orders() to service_role;
grant execute on function public.claim_rider_offer_reminders() to service_role;

create or replace function public.invoke_nighters_dispatch()
returns void
language plpgsql
security definer
set search_path = public, vault, net, pg_temp
as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url
  from vault.decrypted_secrets where name = 'nighters_dispatch_url' limit 1;
  select decrypted_secret into v_secret
  from vault.decrypted_secrets where name = 'nighters_dispatch_secret' limit 1;

  if coalesce(v_url, '') = '' or coalesce(v_secret, '') = '' then
    raise warning 'Nighters dispatch cron is scheduled, but Vault URL/secret values are missing.';
    return;
  end if;

  perform net.http_get(
    url := rtrim(v_url, '/') || '/api/cron/dispatch',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 10000
  );
end;
$$;

revoke all on function public.invoke_nighters_dispatch() from public, anon, authenticated;

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job
    where jobname = 'nighters-dispatch-every-minute'
    limit 1;
  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;
  perform cron.schedule(
    'nighters-dispatch-every-minute',
    '* * * * *',
    'select public.invoke_nighters_dispatch();'
  );
end;
$$;
