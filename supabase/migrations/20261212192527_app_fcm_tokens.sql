create table if not exists public.app_fcm_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('customer', 'admin', 'kitchen', 'rider')),
  token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists app_fcm_tokens_user_idx
  on public.app_fcm_tokens (user_id);

alter table public.app_fcm_tokens enable row level security;
grant select, insert, update, delete on table public.app_fcm_tokens to service_role;

insert into public.app_fcm_tokens (user_id, role, token, created_at, updated_at)
select user_id, role, token, created_at, updated_at
from public.staff_fcm_tokens
on conflict (token) do update
set user_id = excluded.user_id,
    role = excluded.role,
    updated_at = excluded.updated_at;
