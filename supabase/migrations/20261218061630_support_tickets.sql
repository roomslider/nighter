create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  subject text not null check (char_length(btrim(subject)) between 2 and 120),
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'resolved', 'closed')),
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  assigned_to uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.support_ticket_messages (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_role text not null check (sender_role in ('customer', 'admin')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index support_tickets_customer_updated_idx
  on public.support_tickets (customer_id, updated_at desc);
create index support_tickets_status_updated_idx
  on public.support_tickets (status, updated_at desc);
create index support_ticket_messages_ticket_created_idx
  on public.support_ticket_messages (ticket_id, created_at);

alter table public.support_tickets enable row level security;
alter table public.support_ticket_messages enable row level security;

revoke all on table public.support_tickets from public, anon;
revoke all on table public.support_ticket_messages from public, anon;
grant select on table public.support_tickets to authenticated;
grant select on table public.support_ticket_messages to authenticated;
grant all on table public.support_tickets to service_role;
grant all on table public.support_ticket_messages to service_role;

create policy support_tickets_read_own_or_admin
  on public.support_tickets for select to authenticated
  using (
    customer_id = (select auth.uid())
    or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

create policy support_ticket_messages_read_own_or_admin
  on public.support_ticket_messages for select to authenticated
  using (
    exists (
      select 1
      from public.support_tickets t
      where t.id = ticket_id
        and (
          t.customer_id = (select auth.uid())
          or (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
        )
    )
  );

create or replace function public.create_support_ticket(
  p_customer_id uuid,
  p_subject text,
  p_body text,
  p_order_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_message public.support_ticket_messages%rowtype;
begin
  if char_length(btrim(coalesce(p_subject, ''))) not between 2 and 120
      or char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then
    raise exception 'Invalid support ticket content.' using errcode = '22023';
  end if;

  if p_order_id is not null and not exists (
    select 1 from public.orders
    where id = p_order_id and customer_id = p_customer_id
  ) then
    raise exception 'Order not found for customer.' using errcode = 'P0002';
  end if;

  insert into public.support_tickets (customer_id, order_id, subject)
  values (p_customer_id, p_order_id, btrim(p_subject))
  returning * into v_ticket;

  insert into public.support_ticket_messages (ticket_id, sender_id, sender_role, body)
  values (v_ticket.id, p_customer_id, 'customer', btrim(p_body))
  returning * into v_message;

  return jsonb_build_object('ticket', to_jsonb(v_ticket), 'message', to_jsonb(v_message));
end;
$$;

create or replace function public.post_support_ticket_message(
  p_ticket_id uuid,
  p_sender_id uuid,
  p_sender_role text,
  p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_message public.support_ticket_messages%rowtype;
begin
  if p_sender_role not in ('customer', 'admin')
      or char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then
    raise exception 'Invalid support message.' using errcode = '22023';
  end if;

  select * into v_ticket
  from public.support_tickets
  where id = p_ticket_id
  for update;
  if not found or (p_sender_role = 'customer' and v_ticket.customer_id <> p_sender_id) then
    raise exception 'Support ticket not found.' using errcode = 'P0002';
  end if;

  insert into public.support_ticket_messages (ticket_id, sender_id, sender_role, body)
  values (p_ticket_id, p_sender_id, p_sender_role, btrim(p_body))
  returning * into v_message;

  update public.support_tickets set updated_at = now() where id = p_ticket_id;
  return to_jsonb(v_message);
end;
$$;

revoke all on function public.create_support_ticket(uuid, text, text, uuid) from public, anon, authenticated;
revoke all on function public.post_support_ticket_message(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_support_ticket(uuid, text, text, uuid) to service_role;
grant execute on function public.post_support_ticket_message(uuid, uuid, text, text) to service_role;
