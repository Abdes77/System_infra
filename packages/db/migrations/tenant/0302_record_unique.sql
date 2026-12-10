-- Unique fields (docs/design/part-03.md 3.1): the state of the build of a field's keys, and the
-- keys themselves. The primary key of record_unique_keys is what makes a value unique.
create table tenant.record_unique_fields (
  tenant_id uuid not null,
  field_id uuid not null,
  type_id uuid not null,
  state text not null,
  duplicates int not null default 0,
  sample jsonb not null default '[]',
  cursor uuid,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (tenant_id, field_id),
  constraint record_unique_fields_state_check check (state in ('building', 'active', 'failed'))
);
select tenant_fn.protect('tenant.record_unique_fields');

create table tenant.record_unique_keys (
  tenant_id uuid not null,
  field_id uuid not null,
  value_hash text not null,
  type_id uuid not null,
  record_id uuid not null,
  primary key (tenant_id, field_id, value_hash)
);
create index record_unique_keys_record_idx on tenant.record_unique_keys (tenant_id, record_id);
select tenant_fn.protect('tenant.record_unique_keys');
