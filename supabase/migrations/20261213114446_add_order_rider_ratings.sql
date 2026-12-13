alter table public.order_reviews
  add column if not exists rider_rating smallint check (rider_rating between 1 and 5),
  add column if not exists rider_review text not null default '' check (char_length(rider_review) <= 300);
