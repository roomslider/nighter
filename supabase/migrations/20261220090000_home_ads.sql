create table public.home_ads (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 2 and 80),
  description text not null default '' check (char_length(description) <= 500),
  image_url text,
  action_type text not null default 'none'
    check (action_type in ('none', 'menu_category', 'offers', 'external_url')),
  action_label text,
  action_value text,
  active boolean not null default true,
  position integer not null default 0 check (position >= 0),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint home_ads_action_fields_check check (
    (action_type = 'none' and action_label is null and action_value is null)
    or (action_type = 'offers' and action_label is not null and action_value is null)
    or (
      action_type in ('menu_category', 'external_url')
      and action_label is not null
      and action_value is not null
    )
  )
);

create index home_ads_active_position_idx
  on public.home_ads (position, created_at)
  where active = true;

alter table public.home_ads enable row level security;
revoke all on table public.home_ads from public, anon, authenticated;
grant select on table public.home_ads to anon, authenticated;
grant all on table public.home_ads to service_role;

create policy home_ads_public_read_active
  on public.home_ads for select to anon, authenticated
  using (active = true);
