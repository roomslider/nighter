create table if not exists public.customer_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

create index if not exists customer_activity_last_seen_idx
  on public.customer_activity (last_seen_at desc);

alter table public.customer_activity enable row level security;
revoke all on public.customer_activity from public, anon, authenticated;
grant all on public.customer_activity to service_role;

create or replace function public.record_customer_activity(p_user_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.customer_activity (user_id, last_seen_at)
  values (p_user_id, now())
  on conflict (user_id) do update
    set last_seen_at = excluded.last_seen_at
    where customer_activity.last_seen_at < now() - interval '20 seconds';
$$;

revoke all on function public.record_customer_activity(uuid) from public, anon, authenticated;
grant execute on function public.record_customer_activity(uuid) to service_role;
