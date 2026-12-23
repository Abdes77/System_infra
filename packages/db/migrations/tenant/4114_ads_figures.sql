-- Advertising (track TADS, docs/design/part-41.md section 7, autobuild/SPEC.md Q41.1111 and
-- Q41.1116): what an account and each object in it cost and brought per day (`ads_figures`), and
-- how far each reading of an account got (`ads_reads`). Money is whole minor units of the account's
-- currency; a day is in the account's zone. No foreign key: the account is checked in code, and a
-- figure may name an object that no list has shown (Q41.1171). `updated_at` is set by the writer.
create table tenant.ads_figures (
  tenant_id uuid not null,
  account_id uuid not null,
  day date not null,
  -- `account` too: at TikTok campaigns that are in no list spend as well.
  level text not null,
  -- The platform's id of the object; at level `account` the account's own.
  external_id text not null,
  -- No defaults: a figure nobody gave would read as nothing spent.
  spend_minor bigint not null,
  impressions bigint not null,
  clicks bigint not null,
  -- The platform's own count, which may be a fraction, and its value.
  platform_leads numeric(14,4) not null,
  platform_value_minor bigint,
  -- The start of the reading it came with.
  read_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, account_id, day, level, external_id),
  constraint ads_figures_level_check
    check (level in ('account', 'campaign', 'ad_group', 'ad', 'keyword')),
  constraint ads_figures_external_id_length check (char_length(external_id) between 1 and 200),
  constraint ads_figures_spend_min check (spend_minor >= 0),
  constraint ads_figures_impressions_min check (impressions >= 0),
  constraint ads_figures_clicks_min check (clicks >= 0),
  -- `NaN` is a numeric, and greater than every number.
  constraint ads_figures_platform_leads_check check (platform_leads >= 0 and platform_leads < 'NaN'),
  constraint ads_figures_platform_value_min check (platform_value_minor >= 0)
);
create index ads_figures_day_idx on tenant.ads_figures (tenant_id, day);
select tenant_fn.protect('tenant.ads_figures');

create table tenant.ads_reads (
  tenant_id uuid not null,
  account_id uuid not null,
  kind text not null,
  -- How far it got; null: nothing under way.
  cursor jsonb,
  day date,
  wanted_until date,
  lease_until timestamptz,
  complete_at timestamptz,
  failures integer not null default 0,
  -- A code, never the platform's words.
  last_error text,
  -- The report under way: an id that a request may name.
  report_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, account_id, kind),
  constraint ads_reads_kind_check
    check (kind in ('structure', 'watch', 'daily', 'corrections', 'terms')),
  constraint ads_reads_cursor_check
    check (jsonb_typeof(cursor) = 'object' and octet_length(cursor::text) <= 65536),
  constraint ads_reads_failures_min check (failures >= 0),
  constraint ads_reads_last_error_length check (char_length(last_error) between 1 and 200),
  constraint ads_reads_report_id_length check (char_length(report_id) between 1 and 500)
);
select tenant_fn.protect('tenant.ads_reads');

-- Only the daily cleaning of `erp_client` deletes (Q41.1119: figures after 25 months, reads after 90
-- days); staff never delete a row. A deleted tenant's rows go with `tenant_fn.purge_tenant`.
revoke delete on tenant.ads_figures, tenant.ads_reads from erp_admin;
