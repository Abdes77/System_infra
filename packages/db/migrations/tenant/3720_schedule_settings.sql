-- Meeting scheduling (track TSCH, docs/design/part-37.md M3 and 3, autobuild/SPEC.md Q37.32): the
-- tenant's schedule settings, one row, created on the first write, shaped as
-- `tenant.inbox_settings`. `bindings` names the record type and field keys the schedule writes;
-- `rules` holds the meeting rules (hours, time zone, slot step, length, buffers, lead time).
-- `version` is bumped only by an administrator's bind and settings save; the booking lock
-- (`select ... for update`, packages/server/src/schedule/holds.ts) never writes the row. The
-- default grants of 0001 apply (both roles, all verbs); only the server reads these tables.
create table tenant.schedule_settings (
  tenant_id uuid not null,
  bindings jsonb not null default '{}',
  rules jsonb not null default '{}',
  version int not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id),
  constraint schedule_settings_bindings_object check (jsonb_typeof(bindings) = 'object'),
  constraint schedule_settings_bindings_size check (octet_length(bindings::text) <= 8192),
  constraint schedule_settings_rules_object check (jsonb_typeof(rules) = 'object'),
  constraint schedule_settings_rules_size check (octet_length(rules::text) <= 16384)
);
select tenant_fn.protect('tenant.schedule_settings');
