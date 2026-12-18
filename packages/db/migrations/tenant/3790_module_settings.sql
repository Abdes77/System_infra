-- Module settings (track TSET, docs/design/part-37.md section 3, autobuild/SPEC.md Q37.121): the
-- tenant's own value of one declared setting (`@erp/settings-registry`), one row per module and
-- key, created on the first write. A reset keeps the row as a tombstone (`value` null,
-- `cleared_at` set, `version` bumped), so versions keep counting and an old expected version can
-- never write after a reset. `key` follows `KEY_PATTERN` of the registry (dotted lower-case
-- segments, at most 64 characters). The size check is a backstop looser than the application's
-- 16,384 bytes of canonical JSON, because `jsonb::text` adds spaces. Existing tenants get an
-- empty table; nothing is converted. The default grants of 0001 apply (both roles, all verbs);
-- only the server reads this table.
create table tenant.module_settings (
  tenant_id uuid not null,
  module text not null,
  key text not null,
  value jsonb,
  cleared_at timestamptz,
  version int not null default 1,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, module, key),
  constraint module_settings_tombstone check ((value is null) = (cleared_at is not null)),
  constraint module_settings_module_check check (module ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint module_settings_key_check check (
    char_length(key) <= 64 and key ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)*$'
  ),
  constraint module_settings_version_check check (version >= 1),
  constraint module_settings_value_size check (octet_length(value::text) <= 32768)
);
select tenant_fn.protect('tenant.module_settings');
