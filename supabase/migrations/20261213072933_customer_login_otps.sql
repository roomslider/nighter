create table if not exists public.customer_login_otps (
  phone text primary key check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  otp_hash text not null check (otp_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  attempts smallint not null default 0 check (attempts between 0 and 3),
  sent_at timestamptz not null default now(),
  consumed_at timestamptz
);

alter table public.customer_login_otps enable row level security;
revoke all on table public.customer_login_otps from public, anon, authenticated;
grant all on table public.customer_login_otps to service_role;

create or replace function public.issue_customer_login_otp(
  p_phone text,
  p_otp_hash text,
  p_expires_at timestamptz
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  issued boolean;
begin
  if p_phone !~ '^\+[1-9][0-9]{7,14}$'
     or p_otp_hash !~ '^[0-9a-f]{64}$'
     or p_expires_at <= now()
     or p_expires_at > now() + interval '5 minutes 10 seconds' then
    raise exception 'Invalid OTP challenge';
  end if;

  insert into public.customer_login_otps (
    phone, otp_hash, expires_at, attempts, sent_at, consumed_at
  )
  values (p_phone, p_otp_hash, p_expires_at, 0, now(), null)
  on conflict (phone) do update
  set otp_hash = excluded.otp_hash,
      expires_at = case
        when public.customer_login_otps.otp_hash = excluded.otp_hash
          then public.customer_login_otps.expires_at
        else excluded.expires_at
      end,
      attempts = case
        when public.customer_login_otps.otp_hash = excluded.otp_hash
          then public.customer_login_otps.attempts
        else 0
      end,
      sent_at = case
        when public.customer_login_otps.otp_hash = excluded.otp_hash
          then public.customer_login_otps.sent_at
        else now()
      end,
      consumed_at = case
        when public.customer_login_otps.otp_hash = excluded.otp_hash
          then public.customer_login_otps.consumed_at
        else null
      end
  where public.customer_login_otps.otp_hash = excluded.otp_hash
     or public.customer_login_otps.sent_at <= now() - interval '60 seconds'
  returning true into issued;

  return coalesce(issued, false);
end;
$$;

create or replace function public.verify_customer_login_otp(
  p_phone text,
  p_otp_hash text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  challenge public.customer_login_otps%rowtype;
begin
  if p_phone !~ '^\+[1-9][0-9]{7,14}$'
     or p_otp_hash !~ '^[0-9a-f]{64}$' then
    return 'invalid';
  end if;

  select * into challenge
  from public.customer_login_otps
  where phone = p_phone
  for update;

  if not found then
    return 'invalid';
  end if;
  if challenge.consumed_at is not null or challenge.attempts >= 3 then
    return 'locked';
  end if;
  if challenge.expires_at <= now() then
    update public.customer_login_otps
    set consumed_at = now()
    where phone = p_phone;
    return 'expired';
  end if;
  if challenge.otp_hash = p_otp_hash then
    update public.customer_login_otps
    set consumed_at = now()
    where phone = p_phone;
    return 'valid';
  end if;

  update public.customer_login_otps
  set attempts = attempts + 1,
      consumed_at = case when attempts + 1 >= 3 then now() else null end
  where phone = p_phone;

  return case when challenge.attempts + 1 >= 3 then 'locked' else 'invalid' end;
end;
$$;

revoke all on function public.issue_customer_login_otp(text, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.verify_customer_login_otp(text, text)
  from public, anon, authenticated;
grant execute on function public.issue_customer_login_otp(text, text, timestamptz)
  to service_role;
grant execute on function public.verify_customer_login_otp(text, text)
  to service_role;
