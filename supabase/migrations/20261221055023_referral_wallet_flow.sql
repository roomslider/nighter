alter table public.customer_profiles
  add column if not exists referral_code text,
  add column if not exists referred_by uuid references public.customer_profiles(id) on delete set null,
  add column if not exists profile_completed_at timestamptz,
  add column if not exists referral_applied_at timestamptz;

update public.customer_profiles
set referral_code = 'N' || upper(replace(id::text, '-', ''))
where referral_code is null;

-- Preserve completed legacy profiles while leaving generated OTP-only profiles eligible
-- to finish setup and apply a first-time referral code.
update public.customer_profiles
set profile_completed_at = coalesce(updated_at, now()),
    referral_applied_at = coalesce(updated_at, now())
where profile_completed_at is null
  and username !~ '^nighter_[0-9a-f]{20}$'
  and case
    when jsonb_typeof(addresses) = 'array' then jsonb_array_length(addresses) > 0
    else false
  end
  and length(btrim(full_name)) >= 2
  and length(btrim(phone)) > 0;

create unique index if not exists customer_profiles_username_ci_uidx
  on public.customer_profiles (lower(username));
create unique index if not exists customer_profiles_referral_code_ci_uidx
  on public.customer_profiles (upper(referral_code))
  where referral_code is not null;

alter table public.orders
  add column if not exists wallet_credit_inr integer not null default 0;

alter table public.orders drop constraint if exists orders_total_inr_check;
alter table public.orders drop constraint if exists orders_wallet_total_valid;
alter table public.orders add constraint orders_wallet_total_valid
  check (
    wallet_credit_inr >= 0
    and wallet_credit_inr <= subtotal_inr + delivery_fee_inr
    and total_inr = subtotal_inr + delivery_fee_inr - wallet_credit_inr
  );

create table if not exists public.customer_wallet_transactions (
  id bigint generated always as identity primary key,
  customer_id uuid not null references auth.users(id) on delete cascade,
  amount_inr integer not null check (amount_inr <> 0),
  entry_type text not null check (entry_type in ('referral_credit', 'wallet_redemption')),
  description text not null,
  idempotency_key text not null unique,
  related_user_id uuid references auth.users(id) on delete set null,
  related_order_id uuid references public.orders(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint customer_wallet_entry_sign_valid check (
    (entry_type = 'referral_credit' and amount_inr > 0) or
    (entry_type = 'wallet_redemption' and amount_inr < 0)
  )
);

create index if not exists customer_wallet_transactions_customer_created_idx
  on public.customer_wallet_transactions (customer_id, created_at desc, id desc);

alter table public.customer_wallet_transactions enable row level security;
grant select on table public.customer_wallet_transactions to authenticated;
grant all on table public.customer_wallet_transactions to service_role;
grant usage, select on sequence public.customer_wallet_transactions_id_seq to service_role;

drop policy if exists "Customers read own wallet transactions"
  on public.customer_wallet_transactions;
create policy "Customers read own wallet transactions"
  on public.customer_wallet_transactions for select to authenticated
  using (customer_id = auth.uid());

insert into public.app_settings(key, value)
values ('referral_bonus_inr', '0'::jsonb)
on conflict (key) do nothing;

create or replace function public.prepare_customer_profile_referral_fields()
returns trigger
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if auth.role() is distinct from 'service_role' then
    if tg_op = 'UPDATE' then
      if old.profile_completed_at is not null and new.username is distinct from old.username then
        raise exception using errcode = '23514', message = 'username_immutable';
      end if;
      new.referral_code := old.referral_code;
      new.referred_by := old.referred_by;
      new.profile_completed_at := old.profile_completed_at;
      new.referral_applied_at := old.referral_applied_at;
    else
      new.referred_by := null;
      new.profile_completed_at := null;
      new.referral_applied_at := null;
    end if;
  end if;

  if new.referral_code is null then
    new.referral_code := 'N' || upper(replace(new.id::text, '-', ''));
  end if;
  return new;
end;
$$;

drop trigger if exists customer_profiles_referral_fields_guard
  on public.customer_profiles;
create trigger customer_profiles_referral_fields_guard
before insert or update on public.customer_profiles
for each row execute function public.prepare_customer_profile_referral_fields();

create or replace function public.complete_customer_profile(
  p_user_id uuid,
  p_username text,
  p_full_name text,
  p_phone text,
  p_age integer,
  p_addresses jsonb,
  p_referral_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_profile public.customer_profiles%rowtype;
  v_referrer_id uuid;
  v_referral_code text;
  v_bonus integer;
  v_is_first_completion boolean;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'service_role_required';
  end if;
  if p_user_id is null or not exists (
    select 1 from auth.users
    where id = p_user_id
      and (phone_confirmed_at is not null or email_confirmed_at is not null)
  ) then
    raise exception using errcode = '42501', message = 'profile_unverified';
  end if;
  if p_age is not null and (p_age < 13 or p_age > 120) then
    raise exception using errcode = '23514', message = 'age_invalid';
  end if;

  select * into v_profile
  from public.customer_profiles
  where id = p_user_id
  for update;
  v_is_first_completion := not found or v_profile.profile_completed_at is null;

  if v_is_first_completion and p_username !~ '^[A-Za-z0-9_]{3,24}$' then
    raise exception using errcode = '23514', message = 'username_invalid';
  end if;
  if found and v_profile.profile_completed_at is not null
     and lower(v_profile.username) is distinct from lower(p_username) then
    raise exception using errcode = '23514', message = 'username_immutable';
  end if;

  if v_is_first_completion and nullif(btrim(p_referral_code), '') is not null then
    v_referral_code := upper(btrim(p_referral_code));
    select id into v_referrer_id
    from public.customer_profiles
    where upper(referral_code) = v_referral_code;
    if v_referrer_id is null then
      raise exception using errcode = '23514', message = 'referral_code_invalid';
    end if;
    if v_referrer_id = p_user_id then
      raise exception using errcode = '23514', message = 'referral_self_not_allowed';
    end if;
  end if;

  select coalesce((value #>> '{}')::integer, 0) into v_bonus
  from public.app_settings
  where key = 'referral_bonus_inr';
  v_bonus := coalesce(v_bonus, 0);

  insert into public.customer_profiles (
    id, username, full_name, phone, age, addresses, referral_code,
    referred_by, profile_completed_at, referral_applied_at, updated_at
  ) values (
    p_user_id,
    case when v_is_first_completion then lower(p_username) else v_profile.username end,
    btrim(p_full_name),
    p_phone,
    p_age,
    p_addresses,
    coalesce(v_profile.referral_code, 'N' || upper(replace(p_user_id::text, '-', ''))),
    case when v_is_first_completion then v_referrer_id else v_profile.referred_by end,
    coalesce(v_profile.profile_completed_at, now()),
    coalesce(v_profile.referral_applied_at, now()),
    now()
  )
  on conflict (id) do update set
    username = excluded.username,
    full_name = excluded.full_name,
    phone = excluded.phone,
    age = excluded.age,
    addresses = excluded.addresses,
    referred_by = excluded.referred_by,
    profile_completed_at = excluded.profile_completed_at,
    referral_applied_at = excluded.referral_applied_at,
    updated_at = excluded.updated_at
  returning * into v_profile;

  if v_is_first_completion and v_referrer_id is not null and v_bonus > 0 then
    insert into public.customer_wallet_transactions (
      customer_id, amount_inr, entry_type, description, idempotency_key, related_user_id
    ) values
      (
        p_user_id, v_bonus, 'referral_credit',
        'Referral welcome credit', 'referral:referred:' || p_user_id::text, v_referrer_id
      ),
      (
        v_referrer_id, v_bonus, 'referral_credit',
        'Friend referral credit', 'referral:referrer:' || p_user_id::text, p_user_id
      )
    on conflict (idempotency_key) do nothing;
  end if;

  return to_jsonb(v_profile);
end;
$$;

create or replace function public.customer_wallet_balance(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_balance bigint;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'service_role_required';
  end if;
  select coalesce(sum(amount_inr), 0) into v_balance
  from public.customer_wallet_transactions
  where customer_id = p_user_id;
  return greatest(0, least(v_balance, 2147483647))::integer;
end;
$$;

create or replace function public.place_order_with_wallet(
  p_order jsonb,
  p_use_wallet boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_balance bigint;
  v_credit integer := 0;
begin
  if auth.role() is distinct from 'service_role' then
    raise exception using errcode = '42501', message = 'service_role_required';
  end if;

  select * into v_order from jsonb_populate_record(null::public.orders, p_order);
  if v_order.id is null or v_order.customer_id is null or v_order.total_inr is null then
    raise exception using errcode = '23514', message = 'order_data_invalid';
  end if;
  v_order.wallet_credit_inr := 0;
  v_order.delivery_notes := coalesce(v_order.delivery_notes, '');
  v_order.rider_assignment_mode := coalesce(v_order.rider_assignment_mode, 'auto');
  v_order.workflow_status := coalesce(v_order.workflow_status, v_order.status);
  v_order.refund_status := coalesce(v_order.refund_status, 'none');
  v_order.delivery_otp_attempts := coalesce(v_order.delivery_otp_attempts, 0);
  v_order.notification_status := coalesce(v_order.notification_status, 'pending');
  v_order.created_at := coalesce(v_order.created_at, now());
  v_order.updated_at := coalesce(v_order.updated_at, now());

  perform 1 from public.customer_profiles
  where id = v_order.customer_id
  for update;
  if not found and p_use_wallet then
    raise exception using errcode = '23514', message = 'customer_profile_required';
  end if;

  select coalesce(sum(amount_inr), 0) into v_balance
  from public.customer_wallet_transactions
  where customer_id = v_order.customer_id;

  if p_use_wallet then
    if v_balance <= 0 then
      raise exception using errcode = '23514', message = 'wallet_balance_changed';
    end if;
    v_credit := least(v_balance, v_order.total_inr)::integer;
  end if;
  v_order.wallet_credit_inr := v_credit;
  v_order.total_inr := v_order.total_inr - v_credit;
  if v_order.payment_method = 'cod' and v_order.total_inr = 0 then
    v_order.cod_cash_status := 'not_applicable';
  end if;

  insert into public.orders
  select (v_order).*
  returning * into v_order;

  if v_credit > 0 then
    insert into public.customer_wallet_transactions (
      customer_id, amount_inr, entry_type, description, idempotency_key, related_order_id
    ) values (
      v_order.customer_id, -v_credit, 'wallet_redemption',
      'Applied to order ' || v_order.order_number,
      'order-wallet:' || v_order.id::text, v_order.id
    );
  end if;
  return to_jsonb(v_order);
end;
$$;

revoke all on function public.complete_customer_profile(uuid, text, text, text, integer, jsonb, text)
  from public, anon, authenticated;
revoke all on function public.customer_wallet_balance(uuid)
  from public, anon, authenticated;
revoke all on function public.place_order_with_wallet(jsonb, boolean)
  from public, anon, authenticated;
grant execute on function public.complete_customer_profile(uuid, text, text, text, integer, jsonb, text)
  to service_role;
grant execute on function public.customer_wallet_balance(uuid)
  to service_role;
grant execute on function public.place_order_with_wallet(jsonb, boolean)
  to service_role;
