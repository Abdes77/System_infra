-- The standbys of the databases (track TS7C, docs/design/part-31.md section 3.2, Q31.30):
-- `platform.database_standbys` holds one row per database that has a standby (where it is, its
-- state, how far it is behind, the last error), `platform.standby_credentials` the sealed
-- connection URLs of that standby, one per role. A sealed value opens only with the additional
-- data `erp-standby-credential:v1:<database id>:<role>`, so a value copied to another row does
-- not open. `database_id` is an id of the database registry, or 'platform' for the platform
-- database itself, which is no row of the registry: therefore there is no foreign key. Both tables
-- are copied to the platform's standby on purpose: after a disaster the registry is read there.
-- Only the migrator writes them. erp_client and erp_dispatch hold nothing here. The default
-- privileges of 0001 give erp_admin the table verbs, so they are taken back below: it keeps SELECT
-- on `database_standbys` and holds nothing on `standby_credentials`.
create table platform.database_standbys (
  database_id text primary key,            -- a registry id, or 'platform'
  host text not null check (host in ('neon', 'postgres', 'local')),
  region text not null,
  state text not null default 'preparing'
    check (state in ('preparing', 'copying', 'streaming', 'disabled', 'switched', 'retired')),
  provider_ref jsonb not null default '{}' check (jsonb_typeof(provider_ref) = 'object'),
  lag_seconds int,
  checked_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table platform.standby_credentials (
  database_id text not null,
  role text not null check (role ~ '^[a-z]{2,16}$'),
  sealed text not null,
  key_id text not null,
  updated_at timestamptz not null default now(),
  primary key (database_id, role)
);
revoke all on platform.standby_credentials from erp_admin;
revoke insert, update, delete, truncate on platform.database_standbys from erp_admin;
