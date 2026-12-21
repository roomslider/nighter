alter table public.orders
  add column if not exists handling_fee_inr integer not null default 0;

alter table public.orders
  drop constraint if exists orders_delivery_fee_inr_check;
alter table public.orders
  add constraint orders_delivery_fee_inr_check
  check (delivery_fee_inr >= 0);

alter table public.orders
  drop constraint if exists orders_handling_fee_inr_check;
alter table public.orders
  add constraint orders_handling_fee_inr_check
  check (handling_fee_inr >= 0);

alter table public.orders
  drop constraint if exists orders_total_inr_check;
alter table public.orders
  drop constraint if exists orders_wallet_total_valid;

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orders'
      and column_name = 'wallet_credit_inr'
  ) then
    alter table public.orders
      add constraint orders_wallet_total_valid
      check (
        wallet_credit_inr >= 0
        and wallet_credit_inr <= subtotal_inr + delivery_fee_inr + handling_fee_inr
        and total_inr = subtotal_inr + delivery_fee_inr + handling_fee_inr - wallet_credit_inr
      );
  else
    alter table public.orders
      add constraint orders_total_inr_check
      check (total_inr = subtotal_inr + delivery_fee_inr + handling_fee_inr);
  end if;
end;
$$;
