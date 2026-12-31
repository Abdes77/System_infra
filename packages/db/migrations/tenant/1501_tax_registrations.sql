-- Where a legal entity is registered for tax (part 15, design R1): a VAT number of a country, the
-- one-stop shop (`oss`), or a sales tax permit of a state of the United States, the only scheme with
-- a `region`. One row per entity, country, region and scheme. The entity is checked in code.
create table tenant.tax_registrations (
  tenant_id uuid not null,
  id uuid not null,
  legal_entity_id uuid not null,
  country text not null,
  region text,
  scheme text not null,
  vat_number text not null default '',
  valid_from date not null,
  valid_to date,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint tax_registrations_country_check check (country ~ '^[A-Z]{2}$'),
  constraint tax_registrations_region_check check (region is null or region ~ '^[A-Z]{2}$'),
  constraint tax_registrations_scheme_check check (scheme in ('vat', 'oss', 'us_sales_tax')),
  constraint tax_registrations_region_scheme_check
    check ((scheme = 'us_sales_tax') = (region is not null))
);
create unique index tax_registrations_key
  on tenant.tax_registrations (tenant_id, legal_entity_id, country, coalesce(region, ''), scheme);
select tenant_fn.protect('tenant.tax_registrations');
