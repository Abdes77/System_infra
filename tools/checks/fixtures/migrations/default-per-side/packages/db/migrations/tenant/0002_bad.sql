alter table orders add column placed_at timestamptz not null default now();
