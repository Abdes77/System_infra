-- Which record points at which record through a reference field (docs/design/part-03.md 3.1).
-- Written by the record store only; purge_tenant deletes by tenant_id.
create table tenant.record_links (
  tenant_id uuid not null,
  from_type_id uuid not null,
  from_record_id uuid not null,
  field_id uuid not null,
  to_record_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, from_record_id, field_id, to_record_id)
);
create index record_links_to_idx on tenant.record_links (tenant_id, to_record_id, field_id);
select tenant_fn.protect('tenant.record_links');
