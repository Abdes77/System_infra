-- API keys (track T09A, docs/design/part-09.md section 3.1): one row per key of a workspace. The
-- key text is never here: only the SHA-256 (hex) of its secret, and its last four characters for
-- display. A key acts with one role of the configuration (`role_id`). `audited_until`: the hours of
-- use before it are summarised already; its default is the start of the current UTC hour, so no
-- session time zone moves it.
create table tenant.api_keys (
  tenant_id uuid not null,
  id uuid not null,
  name text not null,
  role_id uuid not null,
  secret_hash text not null,
  last4 text not null,
  status text not null default 'active',
  expires_at timestamptz,
  audited_until timestamptz not null default date_trunc('hour', now(), 'UTC'),
  version int not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  revoked_at timestamptz,
  revoked_by uuid,
  primary key (tenant_id, id),
  constraint api_keys_name_length check (char_length(name) between 1 and 100),
  constraint api_keys_secret_hash_check check (secret_hash ~ '^[0-9a-f]{64}$'),
  constraint api_keys_status_check check (status in ('active', 'revoked')),
  constraint api_keys_version_min check (version >= 1)
);
create index api_keys_active_idx on tenant.api_keys (tenant_id, status, created_at desc);
select tenant_fn.protect('tenant.api_keys');
