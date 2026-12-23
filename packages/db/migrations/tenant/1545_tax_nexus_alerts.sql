-- Sales tax nexus alerts (part 15, design R6): a legal entity passed the threshold of a US region
-- (`region`, the two-letter code) on `reached_on`, measured over `period_from` to `period_to` with
-- the tax pack `pack_version`. No amount or count is stored, and the app roles hold no DELETE.
create table tenant.tax_nexus_alerts (
  tenant_id uuid not null,
  id uuid not null,
  legal_entity_id uuid not null,
  region text not null,
  reached_on date not null,
  period_from date not null,
  period_to date not null,
  pack_version text not null,
  notified_at timestamptz,
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint tax_nexus_alerts_region_check check (region ~ '^[A-Z]{2}$'),
  constraint tax_nexus_alerts_pack_version_length check (char_length(pack_version) between 1 and 40),
  constraint tax_nexus_alerts_period_check check (period_from <= period_to),
  constraint tax_nexus_alerts_reached_check check (period_from <= reached_on),
  constraint tax_nexus_alerts_acknowledged_check
    check (acknowledged_by is null or acknowledged_at is not null)
);
create unique index tax_nexus_alerts_key
  on tenant.tax_nexus_alerts (tenant_id, legal_entity_id, region, period_from);
select tenant_fn.protect('tenant.tax_nexus_alerts');
revoke delete on tenant.tax_nexus_alerts from erp_client, erp_admin;
