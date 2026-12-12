create table if not exists public.staff_fcm_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('kitchen', 'rider')),
  token text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists staff_fcm_tokens_user_idx
  on public.staff_fcm_tokens (user_id);

alter table public.staff_fcm_tokens enable row level security;
grant select, insert, update, delete on table public.staff_fcm_tokens to service_role;
