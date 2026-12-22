-- Manual exchange rates a tenant entered (part 14, design 3.2): 1 `base` is `rate` `quote` on `day`,
-- for one rate type. They win over the public reference rates for that tenant only.
-- The key serves "latest day not after D" for a pair and for the reversed pair: no further index.
create table tenant.exchange_rates (
  tenant_id uuid not null,
  rate_type text not null,
  base text not null,
  quote text not null,
  day date not null,
  rate numeric(24,12) not null,
  note text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, rate_type, base, quote, day),
  constraint exchange_rates_rate_type_check check (rate_type ~ '^[a-z][a-z0-9_]{0,19}$'),
  constraint exchange_rates_base_check check (base ~ '^[A-Z]{3}$'),
  constraint exchange_rates_quote_check check (quote ~ '^[A-Z]{3}$'),
  constraint exchange_rates_pair_check check (quote <> base),
  constraint exchange_rates_rate_check check (rate > 0),
  constraint exchange_rates_note_length check (char_length(note) <= 200)
);
select tenant_fn.protect('tenant.exchange_rates');
