-- Connections to outside services (docs/design/part-08.md §3.1): one row per configured
-- connection of a tenant, named by `key` in the editor. `settings` holds the connector's
-- non-secret settings; the secret values are only in `secret_box`, sealed with the tenant
-- secrets key, and `secret_names` lists which names have a value. `host` is where the calls go.
create table tenant.integration_connections (
  tenant_id uuid not null,
  id uuid not null,
  key text not null,
  name text not null,
  connector text not null,
  host text not null,
  settings jsonb not null default '{}',
  secret_box jsonb,
  secret_names text[] not null default '{}',
  status text not null default 'active',
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  last_test_at timestamptz,
  last_test_ok boolean,
  last_test_code text,
  primary key (tenant_id, id),
  constraint integration_connections_key_pattern check (key ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint integration_connections_name_length check (char_length(name) between 1 and 100),
  constraint integration_connections_connector_length check (char_length(connector) <= 60),
  constraint integration_connections_host_length check (char_length(host) <= 253),
  constraint integration_connections_settings_object check (jsonb_typeof(settings) = 'object'),
  constraint integration_connections_settings_size check (octet_length(settings::text) <= 8192),
  constraint integration_connections_status_check check (status in ('active', 'disabled')),
  constraint integration_connections_version_min check (version >= 1)
);
create unique index integration_connections_key_idx on tenant.integration_connections (tenant_id, key);
select tenant_fn.protect('tenant.integration_connections');
