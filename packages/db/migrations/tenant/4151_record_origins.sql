-- Where a record came from (track TADI), and how many leads an advertisement brought per day. No
-- foreign keys: a record is reached through the record store only, with the caller's own rights. A
-- tenant restore keeps both tables (restore kind `keep`): a rewind would bring back the traces of a
-- person who was deleted, and count a lead that is still here a second time.

-- One row per arrival of a person at a record. `source` is a key of the list of sources and
-- `source_key` the caller's own id of the arrival: again, it writes nothing. One row per record is
-- `is_first`. `platform` is null when no advertisement brought the person. `account_id`,
-- `campaign_id`, `ad_group_id` and `ad_id` are our ids (null: not known), `external_ids` the
-- platform's. `landing` is host and path without the query. Click ids, landing and referrer are
-- never handed to a caller of a procedure. `counted_day` is the day of `ads_lead_days` this row
-- was counted in, null when it was not: the count moves when an unknown ad becomes known.
create table tenant.record_origins (
  tenant_id uuid not null,
  id uuid not null,
  type_id uuid not null,
  record_id uuid not null,
  source text not null,
  source_key text not null,
  is_first boolean not null default false,
  at timestamptz not null,
  landed_at timestamptz,
  platform text,
  account_id uuid,
  campaign_id uuid,
  ad_group_id uuid,
  ad_id uuid,
  external_ids jsonb not null default '{}',
  platform_lead_id text,
  click_ids jsonb not null default '{}',
  utm jsonb not null default '{}',
  landing text,
  referrer_host text,
  country char(2),
  consent text not null,
  counted_day date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint record_origins_source_check check (source ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint record_origins_source_key_len check (char_length(source_key) between 1 and 200),
  constraint record_origins_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint record_origins_external_ids_check
    check (jsonb_typeof(external_ids) = 'object' and octet_length(external_ids::text) <= 65536),
  constraint record_origins_platform_lead_id_len check (char_length(platform_lead_id) <= 200),
  constraint record_origins_click_ids_check
    check (jsonb_typeof(click_ids) = 'object' and octet_length(click_ids::text) <= 65536),
  constraint record_origins_utm_check
    check (jsonb_typeof(utm) = 'object' and octet_length(utm::text) <= 65536),
  constraint record_origins_landing_len check (char_length(landing) <= 500),
  constraint record_origins_referrer_host_len check (char_length(referrer_host) <= 255),
  constraint record_origins_country_check check (country ~ '^[A-Z]{2}$'),
  constraint record_origins_consent_check check (consent in ('granted', 'denied', 'unknown'))
);
create unique index record_origins_source_idx on tenant.record_origins
  (tenant_id, type_id, record_id, source, source_key);
create unique index record_origins_first_idx on tenant.record_origins
  (tenant_id, type_id, record_id) where is_first;
create index record_origins_ad_idx on tenant.record_origins (tenant_id, ad_id);
create index record_origins_platform_idx on tenant.record_origins (tenant_id, platform, at);
select tenant_fn.protect('tenant.record_origins');

-- Leads per day of the account and advertisement. The keys are our ids as text, '' for unknown,
-- without a default, so that a writer says each. The count holds no personal data and stays when a
-- record is deleted: the advertisement did bring the person.
create table tenant.ads_lead_days (
  tenant_id uuid not null,
  day date not null,
  platform text not null,
  account_key text not null,
  campaign_key text not null,
  ad_group_key text not null,
  ad_key text not null,
  leads integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, day, platform, account_key, campaign_key, ad_group_key, ad_key),
  constraint ads_lead_days_platform_check
    check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon')),
  constraint ads_lead_days_keys_len
    check (char_length(account_key) <= 100 and char_length(campaign_key) <= 100
      and char_length(ad_group_key) <= 100 and char_length(ad_key) <= 100),
  constraint ads_lead_days_leads_check check (leads >= 0)
);
select tenant_fn.protect('tenant.ads_lead_days');
