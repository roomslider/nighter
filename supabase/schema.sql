create extension if not exists pgcrypto;

create table if not exists public.customer_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  full_name text not null default '',
  phone text not null default '',
  age integer check (age is null or (age between 13 and 120)),
  addresses jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.customer_profiles
  add column if not exists addresses jsonb not null default '[]'::jsonb;

alter table public.customer_profiles enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'customer_profiles' and policyname = 'Customers read own profile') then
    create policy "Customers read own profile" on public.customer_profiles for select to authenticated
      using (id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'customer_profiles' and policyname = 'Customers update own profile') then
    create policy "Customers update own profile" on public.customer_profiles for update to authenticated
      using (id = auth.uid())
      with check (id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'customer_profiles' and policyname = 'Customers insert own profile') then
    create policy "Customers insert own profile" on public.customer_profiles for insert to authenticated
      with check (id = auth.uid());
  end if;
end $$;

create table if not exists public.menu_items (
  id text primary key,
  name text not null,
  category text not null,
  subcategory text,
  description text not null default '',
  image_url text,
  price_inr integer check (price_inr is null or price_inr >= 0),
  quote_only boolean not null default false,
  has_addons boolean not null default false,
  active boolean not null default true,
  position integer not null default 0,
  updated_at timestamptz not null default now(),
  constraint menu_item_pricing_valid check (
    (quote_only and price_inr is null) or (not quote_only and price_inr is not null)
  )
);

alter table public.menu_items add column if not exists image_url text;

create index if not exists menu_items_active_position_idx
  on public.menu_items (active, position);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null unique,
  idempotency_key text not null unique,
  customer_id uuid references auth.users(id) on delete set null,
  customer_name text not null,
  customer_phone text not null,
  delivery_address text not null,
  delivery_latitude double precision,
  delivery_longitude double precision,
  delivery_notes text not null default '',
  assigned_rider_id uuid references auth.users(id) on delete set null,
  rider_assignment_mode text not null default 'auto' check (rider_assignment_mode in ('auto', 'manual')),
  items jsonb not null,
  subtotal_inr integer not null check (subtotal_inr >= 0),
  delivery_fee_inr integer not null check (delivery_fee_inr in (0, 29)),
  total_inr integer not null check (total_inr = subtotal_inr + delivery_fee_inr),
  payment_method text not null check (payment_method in ('razorpay', 'cod')),
  payment_status text not null check (payment_status in ('pending', 'paid', 'not_required', 'failed')),
  status text not null check (status in ('pending_payment', 'placed', 'accepted', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled')),
  workflow_status text not null default 'placed',
  rejection_reason text,
  refund_status text not null default 'none',
  delivery_otp_hash text,
  delivery_otp_ciphertext text,
  delivery_otp_iv text,
  delivery_otp_tag text,
  delivery_otp_attempts integer not null default 0,
  delivery_otp_verified_at timestamptz,
  delivery_otp_override_reason text,
  delivery_otp_override_by uuid references auth.users(id) on delete set null,
  razorpay_order_id text unique,
  razorpay_payment_id text unique,
  notification_status text not null default 'pending' check (notification_status in ('pending', 'sent', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.orders drop constraint if exists orders_delivery_fee_inr_check;
alter table public.orders add constraint orders_delivery_fee_inr_check
  check (delivery_fee_inr in (0, 29));

alter table public.orders add column if not exists delivery_latitude double precision;
alter table public.orders add column if not exists delivery_longitude double precision;
alter table public.orders add column if not exists assigned_rider_id uuid references auth.users(id) on delete set null;
alter table public.orders add column if not exists rider_assignment_mode text not null default 'auto';
alter table public.orders drop constraint if exists orders_rider_assignment_mode_check;
alter table public.orders add constraint orders_rider_assignment_mode_check
  check (rider_assignment_mode in ('auto', 'manual'));
-- Phase 1 additive migration for existing installations; it preserves legacy order status values.
alter table public.orders add column if not exists workflow_status text;
alter table public.orders add column if not exists rejection_reason text;
alter table public.orders add column if not exists refund_status text not null default 'none';
alter table public.orders add column if not exists delivery_otp_hash text;
alter table public.orders add column if not exists delivery_otp_ciphertext text;
alter table public.orders add column if not exists delivery_otp_iv text;
alter table public.orders add column if not exists delivery_otp_tag text;
alter table public.orders add column if not exists delivery_otp_attempts integer not null default 0;
alter table public.orders add column if not exists delivery_otp_verified_at timestamptz;
alter table public.orders add column if not exists delivery_otp_override_reason text;
alter table public.orders add column if not exists delivery_otp_override_by uuid references auth.users(id) on delete set null;

update public.orders
set workflow_status = case status
  when 'ready_for_pickup' then 'ready'
  else status
end
where workflow_status is null;

alter table public.orders alter column workflow_status set default 'placed';
alter table public.orders alter column workflow_status set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_workflow_status_check'
  ) then
    alter table public.orders add constraint orders_workflow_status_check
      check (workflow_status in (
        'pending_payment', 'placed', 'accepted', 'rejected', 'preparing',
        'ready', 'picked_up', 'out_for_delivery', 'delivered', 'cancelled'
      ));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_refund_status_check'
  ) then
    alter table public.orders add constraint orders_refund_status_check
      check (refund_status in ('none', 'pending', 'processed', 'failed'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_delivery_otp_attempts_check'
  ) then
    alter table public.orders add constraint orders_delivery_otp_attempts_check
      check (delivery_otp_attempts between 0 and 5);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_status_check'
  ) then
    alter table public.orders add constraint orders_status_check
      check (status in ('pending_payment', 'placed', 'accepted', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_delivery_coordinates_check'
  ) then
    alter table public.orders add constraint orders_delivery_coordinates_check
      check (
        (delivery_latitude is null and delivery_longitude is null) or
        (delivery_latitude is not null and delivery_longitude is not null
          and delivery_latitude between -90 and 90
          and delivery_longitude between -180 and 180)
      );
  end if;
end $$;

create index if not exists orders_customer_created_idx
  on public.orders (customer_id, created_at desc);
create index if not exists orders_status_created_idx
  on public.orders (status, created_at desc);
create index if not exists orders_assigned_rider_status_idx
  on public.orders (assigned_rider_id, status);

create table if not exists public.rider_locations (
  order_id uuid primary key references public.orders(id) on delete cascade,
  rider_id uuid not null references auth.users(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  updated_at timestamptz not null default now()
);

create table if not exists public.order_status_events (
  id bigint generated always as identity primary key,
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_status_events enable row level security;
alter table public.rider_locations enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'menu_items' and policyname = 'Public can read active menu') then
    create policy "Public can read active menu" on public.menu_items for select using (active = true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'menu_items' and policyname = 'Admins manage menu') then
    create policy "Admins manage menu" on public.menu_items for all to authenticated
      using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
      with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'orders' and policyname = 'Customers read own orders') then
    create policy "Customers read own orders" on public.orders for select to authenticated
      using (customer_id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'orders' and policyname = 'Admins manage orders') then
    create policy "Admins manage orders" on public.orders for all to authenticated
      using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
      with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'order_status_events' and policyname = 'Customers read own order events') then
    create policy "Customers read own order events" on public.order_status_events for select to authenticated
      using (
        exists (
          select 1 from public.orders
          where orders.id = order_status_events.order_id
            and orders.customer_id = auth.uid()
        )
      );
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'order_status_events' and policyname = 'Admins manage order events') then
    create policy "Admins manage order events" on public.order_status_events for all to authenticated
      using ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
      with check ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rider_locations' and policyname = 'Customers and assigned riders read live locations') then
    create policy "Customers and assigned riders read live locations" on public.rider_locations for select to authenticated
      using (
        exists (
          select 1 from public.orders
          where orders.id = rider_locations.order_id
            and orders.status = 'out_for_delivery'
            and (
              orders.customer_id = auth.uid()
              or orders.assigned_rider_id = auth.uid()
              or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
            )
        )
      );
  end if;
end $$;

-- Phase 2 rider dispatch, shift presence, and web-push support. Apply after Phase 1.
alter table public.orders
  add column if not exists kitchen_alerted_at timestamptz,
  add column if not exists kitchen_push_sent_at timestamptz,
  add column if not exists rider_dispatch_alerted_at timestamptz;

create table if not exists public.rider_presence (
  rider_id uuid primary key references auth.users(id),
  online boolean not null default false,
  latitude double precision,
  longitude double precision,
  updated_at timestamptz not null default now(),
  constraint rider_presence_coordinates_valid check (
    (latitude is null and longitude is null) or
    (latitude is not null and longitude is not null
      and latitude between -90 and 90 and longitude between -180 and 180)
  )
);
create index if not exists rider_presence_online_updated_idx
  on public.rider_presence (updated_at desc) where online;

create table if not exists public.rider_app_sessions (
  session_id uuid primary key,
  rider_id uuid not null references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
create index if not exists rider_app_sessions_active_idx
  on public.rider_app_sessions (last_seen_at desc, rider_id);

create table if not exists public.rider_order_offers (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  rider_id uuid not null references auth.users(id),
  attempt integer not null check (attempt > 0),
  state text not null default 'offered'
    check (state in ('offered', 'accepted', 'declined', 'timed_out', 'cancelled')),
  offered_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '60 seconds'),
  responded_at timestamptz,
  unique (order_id, attempt)
);

drop index if exists public.rider_order_offers_one_open_per_rider_idx;
create unique index if not exists rider_order_offers_one_open_per_rider_order_idx
  on public.rider_order_offers (rider_id, order_id) where state = 'offered';
create index if not exists rider_order_offers_order_state_idx
  on public.rider_order_offers (order_id, state, attempt desc);
create index if not exists rider_order_offers_expiry_idx
  on public.rider_order_offers (expires_at) where state = 'offered';

create table if not exists public.rider_dispatch_queue (
  order_id uuid primary key references public.orders(id),
  queued_at timestamptz not null default now(),
  last_attempt_at timestamptz,
  attempts integer not null default 0,
  resolved_at timestamptz
);
alter table public.rider_dispatch_queue add column if not exists resolved_at timestamptz;
create index if not exists rider_dispatch_queue_pending_idx
  on public.rider_dispatch_queue (queued_at) where resolved_at is null;

create table if not exists public.staff_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.staff_fcm_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('kitchen', 'rider')),
  token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists staff_push_subscriptions_user_idx
  on public.staff_push_subscriptions (user_id);
create index if not exists staff_fcm_tokens_user_idx
  on public.staff_fcm_tokens (user_id);

alter table public.rider_presence enable row level security;
alter table public.rider_app_sessions enable row level security;
alter table public.rider_order_offers enable row level security;
alter table public.rider_dispatch_queue enable row level security;
alter table public.staff_push_subscriptions enable row level security;
alter table public.staff_fcm_tokens enable row level security;
grant select, insert, update on table public.rider_presence to service_role;
grant select, insert, update, delete on table public.rider_app_sessions to service_role;
grant select on table public.rider_order_offers to service_role;
grant select, insert, update on table public.staff_push_subscriptions to service_role;
grant select, insert, update, delete on table public.staff_fcm_tokens to service_role;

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

do $$
begin
  if not exists (
    select 1 from pg_trigger where tgname = 'orders_prevent_concurrent_rider_assignment'
      and tgrelid = 'public.orders'::regclass and not tgisinternal
  ) then
    create trigger orders_prevent_concurrent_rider_assignment
      before insert or update of assigned_rider_id, workflow_status on public.orders
      for each row execute function public.prevent_concurrent_rider_assignment();
  end if;
end $$;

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

create or replace function public.claim_unacknowledged_orders()
returns table (order_id uuid, order_number text)
language sql
security definer
set search_path = public, auth, pg_temp
as $$
  update public.orders
    set kitchen_alerted_at = now()
    where workflow_status = 'placed'
      and created_at <= now() - interval '60 seconds'
      and (kitchen_alerted_at is null or kitchen_alerted_at <= now() - interval '1 minute')
    returning id, orders.order_number;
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
          where x.order_id = o.id
            and x.state = 'timed_out'
            and x.responded_at > coalesce(o.rider_dispatch_alerted_at, '-infinity'::timestamptz)
        )
        or (
          (o.assigned_rider_id is null or exists (
            select 1 from public.rider_dispatch_queue q
            where q.order_id = o.id and q.resolved_at is null
          ))
          and o.updated_at <= now() - interval '60 seconds'
          and not exists (
            select 1 from public.rider_order_offers x
            where x.order_id = o.id and x.state = 'offered'
          )
        )
      )
      and (o.rider_dispatch_alerted_at is null or o.rider_dispatch_alerted_at <= now() - interval '1 minute')
    returning o.id, o.order_number;
$$;

create or replace function public.enqueue_accepted_order()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
    if new.workflow_status in ('accepted', 'preparing', 'ready')
       and old.workflow_status not in ('accepted', 'preparing', 'ready') then
      if new.assigned_rider_id is null then
        insert into public.rider_dispatch_queue(order_id) values (new.id)
        on conflict (order_id) do update set resolved_at = null;
      end if;
    elsif old.workflow_status in ('accepted', 'preparing', 'ready')
       and new.workflow_status not in ('accepted', 'preparing', 'ready') then
      update public.rider_order_offers set state = 'cancelled', responded_at = now()
        where order_id = new.id and state = 'offered';
      update public.rider_dispatch_queue set resolved_at = now() where order_id = new.id;
    end if;
    return new;
end;
$$;

do $$
begin
    if not exists (
      select 1 from pg_trigger where tgname = 'orders_enqueue_rider_dispatch'
        and tgrelid = 'public.orders'::regclass and not tgisinternal
    ) then
      create trigger orders_enqueue_rider_dispatch
        after update of workflow_status on public.orders
        for each row execute function public.enqueue_accepted_order();
    end if;
end $$;

revoke all on function public.dispatch_next_rider(uuid) from public, anon, authenticated;
revoke all on function public.respond_to_rider_offer(uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.assign_order_rider(uuid, uuid) from public, anon, authenticated;
revoke all on function public.process_rider_dispatch_queue() from public, anon, authenticated;
revoke all on function public.claim_unacknowledged_orders() from public, anon, authenticated;
revoke all on function public.claim_pending_kitchen_alerts() from public, anon, authenticated;
revoke all on function public.claim_waiting_rider_alerts() from public, anon, authenticated;
revoke all on function public.enqueue_accepted_order() from public, anon, authenticated;
revoke all on function public.prevent_concurrent_rider_assignment() from public, anon, authenticated;
grant execute on function public.dispatch_next_rider(uuid) to service_role;
grant execute on function public.respond_to_rider_offer(uuid, uuid, boolean) to service_role;
grant execute on function public.assign_order_rider(uuid, uuid) to service_role;
grant execute on function public.process_rider_dispatch_queue() to service_role;
grant execute on function public.claim_unacknowledged_orders() to service_role;
grant execute on function public.claim_pending_kitchen_alerts() to service_role;
grant execute on function public.claim_waiting_rider_alerts() to service_role;

-- Phase 3 additive support for order chat and reviews. Apply after Phase 2.
create table if not exists public.order_chat_messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  sender_id uuid references auth.users(id) on delete set null,
  sender_role text not null check (sender_role in ('customer', 'kitchen', 'rider')),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists order_chat_messages_order_created_idx
  on public.order_chat_messages (order_id, created_at);

alter table public.order_chat_messages enable row level security;
grant select on table public.order_chat_messages to authenticated;
grant select, insert on table public.order_chat_messages to service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'order_chat_messages'
      and policyname = 'Order participants read chat messages'
  ) then
    create policy "Order participants read chat messages"
      on public.order_chat_messages for select to authenticated
      using (
        exists (
          select 1 from public.orders o
          where o.id = order_chat_messages.order_id
            and (
              o.customer_id = auth.uid()
              or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
              or (
                (auth.jwt() -> 'app_metadata' ->> 'role') = 'kitchen'
                and o.workflow_status in ('placed', 'accepted', 'preparing', 'ready')
              )
              or (
                (auth.jwt() -> 'app_metadata' ->> 'role') = 'rider'
                and o.assigned_rider_id = auth.uid()
                and o.workflow_status in ('picked_up', 'out_for_delivery', 'delivered')
              )
            )
        )
      );
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'order_chat_messages'
     ) then
    alter publication supabase_realtime add table public.order_chat_messages;
  end if;
end $$;

create table if not exists public.order_reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id),
  customer_id uuid references auth.users(id) on delete set null,
  rating smallint not null check (rating between 1 and 5),
  review text not null default '' check (char_length(review) <= 1500),
  rider_rating smallint check (rider_rating between 1 and 5),
  rider_review text not null default '' check (char_length(rider_review) <= 300),
  staff_reply text not null default '' check (char_length(staff_reply) <= 1000),
  staff_reply_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists order_reviews_created_idx
  on public.order_reviews (created_at desc);

alter table public.order_reviews enable row level security;
grant select on table public.order_reviews to authenticated;
grant select, insert, update on table public.order_reviews to service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'order_reviews'
      and policyname = 'Customers and staff read reviews'
  ) then
    create policy "Customers and staff read reviews"
      on public.order_reviews for select to authenticated
      using (
        customer_id = auth.uid()
        or (auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'kitchen')
      );
  end if;
end $$;

-- Phase 4 additive support for manual refunds, per-order settlement, and rider payouts. Apply after Phase 3.
alter table public.orders add column if not exists refund_reference text;
alter table public.orders add column if not exists refund_note text;
alter table public.orders add column if not exists refund_updated_at timestamptz;
alter table public.orders add column if not exists refund_updated_by uuid references auth.users(id) on delete set null;
alter table public.orders add column if not exists cod_cash_status text;
alter table public.orders add column if not exists cod_cash_received_at timestamptz;
alter table public.orders add column if not exists cod_cash_received_by uuid references auth.users(id) on delete set null;
alter table public.orders add column if not exists kitchen_settlement_status text;
alter table public.orders add column if not exists kitchen_settled_at timestamptz;
alter table public.orders add column if not exists kitchen_settled_by uuid references auth.users(id) on delete set null;
alter table public.orders add column if not exists rider_earning_inr integer;
alter table public.orders add column if not exists rider_payout_status text;
alter table public.orders add column if not exists rider_paid_at timestamptz;
alter table public.orders add column if not exists rider_paid_by uuid references auth.users(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_cod_cash_status_check'
  ) then
    alter table public.orders add constraint orders_cod_cash_status_check
      check (cod_cash_status is null or cod_cash_status in ('pending_rider', 'received_by_admin', 'not_applicable'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_kitchen_settlement_status_check'
  ) then
    alter table public.orders add constraint orders_kitchen_settlement_status_check
      check (kitchen_settlement_status is null or kitchen_settlement_status in ('pending', 'settled'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_rider_earning_check'
  ) then
    alter table public.orders add constraint orders_rider_earning_check
      check (rider_earning_inr is null or rider_earning_inr >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_rider_payout_status_check'
  ) then
    alter table public.orders add constraint orders_rider_payout_status_check
      check (rider_payout_status is null or rider_payout_status in ('pending', 'paid'));
  end if;
end $$;

-- Phase 5 additive support for admin-managed coupons and checkout discounts. Apply after Phase 4.
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
grant all on table public.app_settings to service_role;

create table if not exists public.coupons (
  code text primary key check (code ~ '^[A-Z0-9-]{3,32}$'),
  discount_type text not null check (discount_type in ('fixed', 'percent')),
  discount_value integer not null check (discount_value > 0),
  minimum_subtotal_inr integer not null default 0 check (minimum_subtotal_inr >= 0),
  active boolean not null default true,
  starts_at timestamptz,
  expires_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint coupon_percent_valid check (discount_type <> 'percent' or discount_value <= 100),
  constraint coupon_dates_valid check (expires_at is null or starts_at is null or expires_at > starts_at)
);

alter table public.coupons enable row level security;
grant all on table public.coupons to service_role;

alter table public.orders add column if not exists gross_subtotal_inr integer;
alter table public.orders add column if not exists discount_inr integer not null default 0;
alter table public.orders add column if not exists coupon_code text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.orders'::regclass
      and conname = 'orders_discount_amount_check'
  ) then
    alter table public.orders add constraint orders_discount_amount_check
      check (discount_inr >= 0 and (gross_subtotal_inr is null or gross_subtotal_inr >= discount_inr));
  end if;
end $$;

-- Phase 6 additive support for customer order-status Web Push. Apply after Phase 5.
create table if not exists public.customer_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists customer_push_subscriptions_user_idx
  on public.customer_push_subscriptions (user_id);

alter table public.customer_push_subscriptions enable row level security;
revoke all on table public.customer_push_subscriptions from anon, authenticated;
grant select, insert, update, delete on table public.customer_push_subscriptions to service_role;

create table if not exists public.site_page_view_counts (
  page_day date not null,
  page_path text not null check (page_path ~ '^/[A-Za-z0-9/_-]{0,179}$' and page_path !~ '//'),
  visits bigint not null default 0 check (visits >= 0),
  updated_at timestamptz not null default now(),
  primary key (page_day, page_path)
);
create index if not exists site_page_view_counts_path_day_idx
  on public.site_page_view_counts (page_path, page_day desc);

alter table public.site_page_view_counts enable row level security;
revoke all on table public.site_page_view_counts from anon, authenticated;
revoke all on table public.site_page_view_counts from service_role;

create or replace function public.record_site_page_view(p_page_path text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_page_path is null or p_page_path !~ '^/[A-Za-z0-9/_-]{0,179}$' or p_page_path ~ '//' then
    raise exception 'Invalid page path';
  end if;

  insert into public.site_page_view_counts (page_day, page_path, visits)
  values ((now() at time zone 'Asia/Kolkata')::date, p_page_path, 1)
  on conflict (page_day, page_path)
  do update set visits = site_page_view_counts.visits + 1, updated_at = now();
end;
$$;
revoke all on function public.record_site_page_view(text) from public, anon, authenticated;
grant execute on function public.record_site_page_view(text) to service_role;

create or replace function public.get_site_page_analytics(p_days integer default 14)
returns table (day date, page_path text, visits bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    page_view.page_day as day,
    page_view.page_path,
    page_view.visits
  from public.site_page_view_counts as page_view
  where page_view.page_day >=
      ((now() at time zone 'Asia/Kolkata')::date - (least(greatest(p_days, 1), 90) - 1))
  order by 1, 2;
$$;
revoke all on function public.get_site_page_analytics(integer) from public, anon, authenticated;
grant execute on function public.get_site_page_analytics(integer) to service_role;
