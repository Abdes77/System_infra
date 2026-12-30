-- Advertising (track TADS, docs/design/part-41.md section 7, autobuild/SPEC.md Q41.1115 and
-- Q41.1116): what a platform bills on top of the ads, per day and country
-- (`ads_platform_fee_days`), the country a platform itself gives to a place it found
-- (`ads_assets.country`), the last reading of an account's counter at the platform
-- (`ads_accounts.cap_reading`), and of the tenant: what the money's port still has to hear
-- (`port_owed`) and since when it pays the country fees (`country_fees_at`, `percent_on_all_at`).
-- Money is whole minor units of the account's currency; a day is in the account's zone. No foreign
-- key: the account is checked in code. `updated_at` is set by the writer. Every new column is null
-- in the rows that exist, which is right for all of them.
create table tenant.ads_platform_fee_days (
  tenant_id uuid not null,
  account_id uuid not null,
  day date not null,
  -- Where the ads were shown; `unassigned`: what no country explains.
  country text not null,
  -- No defaults: what nobody gave would read as nothing spent, or as a day without a fee.
  spend_minor bigint not null,
  -- The platform itself names the country, and its fee goes by it.
  known boolean not null,
  -- The rate of that day in millionths, and the whole fee: what it cost us, for staff alone.
  rate_ppm integer not null,
  fee_minor bigint not null,
  currency text not null,
  -- What was really taken from the customer, and at which rate. Null: our cost; 0: rounded to nothing.
  customer_minor bigint,
  customer_rate_ppm integer,
  read_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, account_id, day, country),
  constraint ads_platform_fee_days_country_check
    check (country ~ '^[A-Z]{2}$' or country = 'unassigned'),
  constraint ads_platform_fee_days_spend_min check (spend_minor >= 0),
  constraint ads_platform_fee_days_rate_check check (rate_ppm between 0 and 1000000),
  constraint ads_platform_fee_days_fee_min check (fee_minor >= 0),
  constraint ads_platform_fee_days_currency_check check (currency ~ '^[A-Z]{3}$'),
  constraint ads_platform_fee_days_customer_together
    check (num_nulls(customer_minor, customer_rate_ppm) in (0, 2)),
  constraint ads_platform_fee_days_customer_minor_check
    check (customer_minor between 0 and fee_minor),
  constraint ads_platform_fee_days_customer_rate_check
    check (customer_rate_ppm between 1 and 1000000),
  constraint ads_platform_fee_days_customer_known
    check (customer_minor is null or (known and country <> 'unassigned'))
);
select tenant_fn.protect('tenant.ads_platform_fee_days');
-- `erp_client` deletes: a day is written anew as a whole, and the daily cleaning takes the days older
-- than 25 months. Staff never delete a row; a deleted tenant's go with `tenant_fn.purge_tenant`.
revoke delete on tenant.ads_platform_fee_days from erp_admin;

-- The platform's own word for a place; null: it says none.
alter table tenant.ads_assets add column country text;
alter table tenant.ads_assets add constraint ads_assets_country_check
  check (country ~ '^[A-Z]{2}$') not valid;
alter table tenant.ads_assets validate constraint ads_assets_country_check;

-- The reading of spending by country. The wider check is there before the old one goes, and then
-- takes its name.
alter table tenant.ads_reads add constraint ads_reads_kind_check_wider
  check (kind in ('structure', 'watch', 'daily', 'corrections', 'terms', 'country')) not valid;
alter table tenant.ads_reads validate constraint ads_reads_kind_check_wider;
alter table tenant.ads_reads drop constraint ads_reads_kind_check;
alter table tenant.ads_reads rename constraint ads_reads_kind_check_wider to ads_reads_kind_check;

-- Only `limits/cap.ts` reads and makes what is in it.
alter table tenant.ads_accounts add column cap_reading jsonb;
alter table tenant.ads_accounts add constraint ads_accounts_cap_reading_check
  check (jsonb_typeof(cap_reading) = 'object' and octet_length(cap_reading::text) <= 2048) not valid;
alter table tenant.ads_accounts validate constraint ads_accounts_cap_reading_check;

alter table tenant.ads_settings
  -- `{ what: 'lower' | 'stop', ... }` until the port has answered.
  add column port_owed jsonb,
  -- When the tenant first accepted terms that hold the sentence on country fees; `terms_at` moves
  -- with every acceptance.
  add column country_fees_at timestamptz,
  -- When it accepted that our percentage is taken on the country fees too; null: on the ads alone.
  add column percent_on_all_at timestamptz;
-- An object without `what` would make a plain comparison null, and a check lets null pass.
alter table tenant.ads_settings
  add constraint ads_settings_port_owed_check
    check (port_owed is null or (
      jsonb_typeof(port_owed) = 'object' and octet_length(port_owed::text) <= 2048
      and coalesce(port_owed ->> 'what', '') in ('lower', 'stop'))) not valid,
  add constraint ads_settings_country_fees_terms
    check (country_fees_at is null or terms_version is not null) not valid,
  add constraint ads_settings_percent_country_fees
    check (percent_on_all_at is null or country_fees_at is not null) not valid;
alter table tenant.ads_settings
  validate constraint ads_settings_port_owed_check,
  validate constraint ads_settings_country_fees_terms,
  validate constraint ads_settings_percent_country_fees;
