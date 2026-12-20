-- The next number of an auto-number field (docs/design/part-03.md 3.1).
create table tenant.record_counters (
  tenant_id uuid not null,
  field_id uuid not null,
  type_id uuid not null,
  next_value bigint not null default 1,
  primary key (tenant_id, field_id),
  constraint record_counters_next_min check (next_value >= 1)
);
select tenant_fn.protect('tenant.record_counters');
