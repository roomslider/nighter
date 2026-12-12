-- Customer display pricing, order earnings, daily settlements and delayed rider offers.
alter table public.menu_items
  add column if not exists base_price_inr integer,
  add column if not exists display_price_inr integer,
  add column if not exists commission_exempt boolean not null default false;

update public.menu_items
set base_price_inr = coalesce(base_price_inr, price_inr),
    display_price_inr = coalesce(display_price_inr, price_inr);

alter table public.orders
  add column if not exists base_subtotal_inr integer,
  add column if not exists markup_inr integer not null default 0,
  add column if not exists commission_inr integer not null default 0,
  add column if not exists kitchen_earning_inr integer not null default 0,
  add column if not exists platform_earning_inr integer not null default 0,
  add column if not exists kitchen_accepted_at timestamptz,
  add column if not exists estimated_ready_at timestamptz,
  add column if not exists preparation_alerted_at timestamptz,
  add column if not exists delivered_at timestamptz;

alter table public.rider_order_offers
  add column if not exists rejection_reason text;

alter table public.orders
  drop constraint if exists orders_cod_cash_status_check;
alter table public.orders
  add constraint orders_cod_cash_status_check
  check (cod_cash_status is null or cod_cash_status in (
    'pending_rider', 'received_by_rider', 'received_by_admin', 'not_applicable'
  ));

update public.orders
set base_subtotal_inr = coalesce(base_subtotal_inr, gross_subtotal_inr, subtotal_inr),
    kitchen_accepted_at = case
      when workflow_status in ('accepted', 'preparing', 'ready') then coalesce(kitchen_accepted_at, updated_at)
      else kitchen_accepted_at end,
    delivered_at = coalesce(delivered_at, updated_at)
where workflow_status in ('accepted', 'preparing', 'ready', 'delivered');

alter table public.orders alter column base_subtotal_inr set default 0;
alter table public.orders alter column base_subtotal_inr set not null;

create table if not exists public.daily_settlements (
  settlement_date date not null,
  recipient text not null check (recipient in ('kitchen', 'rider', 'platform')),
  amount_inr integer not null default 0 check (amount_inr >= 0),
  status text not null default 'pending' check (status in ('pending', 'settled')),
  settled_at timestamptz,
  settled_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (settlement_date, recipient)
);

create table if not exists public.daily_cod_deposits (
  settlement_date date primary key,
  cod_collected_inr integer not null default 0 check (cod_collected_inr >= 0),
  rider_earnings_inr integer not null default 0 check (rider_earnings_inr >= 0),
  deposit_due_inr integer not null default 0,
  status text not null default 'pending' check (status in ('pending', 'deposited')),
  deposited_at timestamptz,
  deposited_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.order_item_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  customer_id uuid not null references auth.users(id) on delete cascade,
  menu_item_id uuid not null references public.menu_items(id) on delete restrict,
  rating smallint not null check (rating between 1 and 5),
  created_at timestamptz not null default now(),
  unique (order_id, menu_item_id)
);
create index if not exists order_item_reviews_menu_item_idx
  on public.order_item_reviews(menu_item_id);
alter table public.order_item_reviews enable row level security;

alter table public.daily_settlements enable row level security;
alter table public.daily_cod_deposits enable row level security;
grant all on table public.daily_settlements, public.daily_cod_deposits to service_role;

insert into public.app_settings(key, value)
values
  ('markup_type', '"fixed"'::jsonb),
  ('markup_value', '0'::jsonb),
  ('kitchen_commission_percent', '30'::jsonb),
  ('rider_share_percent', '50'::jsonb),
  ('platform_share_percent', '50'::jsonb),
  ('rider_acceptance_timeout_seconds', '120'::jsonb),
  ('restaurant_open', 'true'::jsonb)
on conflict (key) do nothing;

drop index if exists public.orders_one_active_order_per_rider_idx;

create or replace function public.prevent_concurrent_rider_assignment()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_active_count integer;
begin
  if new.assigned_rider_id is null or
     new.workflow_status not in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery') then
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(new.assigned_rider_id::text, 0));
  select count(*) into v_active_count from public.orders o
  where o.assigned_rider_id = new.assigned_rider_id
    and o.workflow_status in ('accepted', 'preparing', 'ready', 'picked_up', 'out_for_delivery')
    and (tg_op = 'INSERT' or o.id <> new.id);
  if v_active_count >= 2 then
    raise exception 'Rider already has two active orders.'
      using errcode = '23505', constraint = 'orders_one_active_order_per_rider_idx';
  end if;
  return new;
end;
$$;

-- Wait until a kitchen has had two minutes to prepare before dispatching.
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
        and x.state in ('declined', 'timed_out')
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

create or replace function public.claim_waiting_rider_alerts()
returns table (order_id uuid, order_number text)
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  update public.orders o
    set rider_dispatch_alerted_at = now()
    where o.workflow_status in ('accepted', 'preparing', 'ready')
      and (
        exists (
          select 1 from public.rider_order_offers x
          where x.order_id = o.id and x.state = 'timed_out'
            and x.responded_at > coalesce(o.rider_dispatch_alerted_at, '-infinity'::timestamptz)
        )
        or (
          o.assigned_rider_id is null
          and o.updated_at <= now() - interval '2 minutes'
          and not exists (
            select 1 from public.rider_order_offers x
            where x.order_id = o.id and x.state = 'offered'
          )
        )
      )
      and (o.rider_dispatch_alerted_at is null or o.rider_dispatch_alerted_at <= now() - interval '1 minute')
    returning o.id, o.order_number;
$$;

create or replace function public.claim_overdue_preparation_orders()
returns table (order_id uuid, order_number text)
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  update public.orders o
    set preparation_alerted_at = now()
    where o.workflow_status in ('accepted', 'preparing')
      and o.estimated_ready_at is not null
      and o.estimated_ready_at <= now()
      and (o.preparation_alerted_at is null or o.preparation_alerted_at <= now() - interval '1 minute')
    returning o.id, o.order_number;
$$;
