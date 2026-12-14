-- Unified inbox (track TINB, docs/design/part-36.md 4.1): the tenant's inbox settings, one row,
-- created on the first write. `bindings` names the record types and field keys the inbox writes
-- (design D2). Existing tenants get an empty table; nothing is converted. The default grants of
-- 0001 apply (both roles, all verbs); only the server reads these tables.
create table tenant.inbox_settings (
  tenant_id uuid not null,
  bindings jsonb not null default '{}',
  version int not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id),
  constraint inbox_settings_bindings_object check (jsonb_typeof(bindings) = 'object'),
  constraint inbox_settings_bindings_size check (octet_length(bindings::text) <= 8192)
);
select tenant_fn.protect('tenant.inbox_settings');
