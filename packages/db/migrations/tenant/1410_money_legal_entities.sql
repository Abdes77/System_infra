-- Legal entities of a tenant (part 14, design D3): the companies the tenant's money is booked in.
-- An entity is archived, never deleted, so ids in records and documents always resolve:
-- the app roles hold no DELETE. Ids and the time zone are checked in code, not tied to other tables.
create table tenant.legal_entities (
  tenant_id uuid not null,
  id uuid not null,
  code text not null,
  name text not null default '',
  legal_name text not null default '',
  country text,
  registration_number text not null default '',
  vat_number text not null default '',
  address jsonb not null default '{}',
  base_currency text not null,
  rate_type text not null default 'spot',
  fiscal_year_start_month smallint not null default 1,
  time_zone text not null default 'UTC',
  is_default boolean not null default false,
  archived_at timestamptz,
  currency_locked_at timestamptz,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint legal_entities_code_key unique (tenant_id, code),
  constraint legal_entities_code_check check (code ~ '^[A-Z0-9]{1,8}$'),
  constraint legal_entities_name_length check (char_length(name) <= 120),
  constraint legal_entities_legal_name_length check (char_length(legal_name) <= 200),
  constraint legal_entities_country_check check (country is null or country ~ '^[A-Z]{2}$'),
  constraint legal_entities_registration_length check (char_length(registration_number) <= 40),
  constraint legal_entities_address_check check (jsonb_typeof(address) = 'object'),
  constraint legal_entities_currency_check check (base_currency ~ '^[A-Z]{3}$'),
  constraint legal_entities_rate_type_check check (rate_type ~ '^[a-z][a-z0-9_]{0,19}$'),
  constraint legal_entities_fiscal_month_check check (fiscal_year_start_month between 1 and 12),
  constraint legal_entities_default_live check (not (is_default and archived_at is not null))
);
create unique index legal_entities_default_idx on tenant.legal_entities (tenant_id) where is_default;
select tenant_fn.protect('tenant.legal_entities');
revoke delete on tenant.legal_entities from erp_client, erp_admin;
