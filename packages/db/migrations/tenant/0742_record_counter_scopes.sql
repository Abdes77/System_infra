-- The next number of an auto-number field with a pattern, per scope (part 7, docs/design/part-07.md
-- 2.27 and 3.3). The scope is `<period>|<per>`: the year (`YYYY`) or month (`YYYY-MM`) the pattern
-- counts by, and the option id or record id of the field it counts per, each empty when the pattern
-- does not use it. A field without a pattern keeps its one row in `tenant.record_counters`.
create table tenant.record_counter_scopes (
  tenant_id uuid not null,
  field_id uuid not null,
  scope text not null,
  type_id uuid not null,
  next_value bigint not null default 1,
  primary key (tenant_id, field_id, scope),
  constraint record_counter_scopes_scope_max check (char_length(scope) <= 120),
  constraint record_counter_scopes_next_min check (next_value >= 1)
);
select tenant_fn.protect('tenant.record_counter_scopes');
