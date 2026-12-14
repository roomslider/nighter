create table if not exists public.admin_notification_schedules (
  id text primary key,
  label text not null,
  title text not null check (char_length(title) between 2 and 80),
  body text not null check (char_length(body) between 2 and 240),
  send_time time without time zone not null,
  active boolean not null default true,
  last_sent_on date,
  claimed_for date,
  claimed_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.admin_notification_schedules enable row level security;
revoke all on public.admin_notification_schedules from public, anon, authenticated;
grant all on public.admin_notification_schedules to service_role;

insert into public.admin_notification_schedules (id, label, title, body, send_time)
values
  ('morning-8', 'Good morning', 'Good morning 🌞', 'Utho bestie! Aaj ka first tasty scene Nighters ke saath set karo 🍳', '08:00'),
  ('evening-6', 'Evening cravings', '6 PM cravings are real 🌆', 'Shaam ho gayi bestie—chai ke saath kuch yummy ho jaaye? ☕', '18:00'),
  ('midnight-12', 'Midnight snack', 'Midnight munchies 🌙', 'Neend se pehle cravings? Apna late-night snack menu mein dekho 👀', '00:00'),
  ('night-2', '2 AM check-in', 'Still awake? 😴', '2 AM gang, bhook lagi hai? Kuch tasty mil jaaye toh night sorted ✨', '02:00'),
  ('night-4', '4 AM cravings', 'Early bird or night owl? 🦉', '4 AM ho gaye—agar cravings jaag rahi hain toh Nighters menu check karo.', '04:00')
on conflict (id) do nothing;

create or replace function public.claim_due_admin_notification_schedules()
returns table (
  schedule_id text,
  label text,
  title text,
  body text,
  scheduled_date date
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_now timestamp without time zone := timezone('Asia/Kolkata', now());
  v_today date := v_now::date;
begin
  return query
  with due as (
    select s.id
    from public.admin_notification_schedules s
    where s.active
      and v_today + s.send_time <= v_now
      and v_today + s.send_time > v_now - interval '15 minutes'
      and (s.last_sent_on is null or s.last_sent_on < v_today)
      and (s.claimed_for is distinct from v_today or s.claimed_at < now() - interval '10 minutes')
    for update skip locked
  ),
  claimed as (
    update public.admin_notification_schedules s
      set claimed_for = v_today, claimed_at = now()
      from due
      where s.id = due.id
      returning s.id, s.label, s.title, s.body
  )
  select claimed.id, claimed.label, claimed.title, claimed.body, v_today
  from claimed;
end;
$$;

create or replace function public.complete_admin_notification_schedule(
  p_schedule_id text,
  p_scheduled_date date,
  p_sent boolean
)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.admin_notification_schedules
    set last_sent_on = case when p_sent then p_scheduled_date else last_sent_on end,
        claimed_for = null,
        claimed_at = null
    where id = p_schedule_id and claimed_for = p_scheduled_date;
$$;

revoke all on function public.claim_due_admin_notification_schedules() from public, anon, authenticated;
revoke all on function public.complete_admin_notification_schedule(text, date, boolean) from public, anon, authenticated;
grant execute on function public.claim_due_admin_notification_schedules() to service_role;
grant execute on function public.complete_admin_notification_schedule(text, date, boolean) to service_role;
