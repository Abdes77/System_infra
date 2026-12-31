-- The registry of tenant databases (track TS6A, docs/design/part-30.md 2.1, 2.2 and 3.1): the
-- columns that describe each database of `platform.databases`, its connection URLs sealed per role
-- in `platform.database_credentials`, and the two functions every app role reads them through.
-- Every allowed value of the checks is there from the start, so a later track never alters a
-- constraint. Every column has a default, so `main` (shared, postgres, active, accepting) and the
-- rows `createTestTenant` registers stay valid.
alter table platform.databases
  add column kind text not null default 'shared',
  add column host text not null default 'postgres',
  add column state text not null default 'active',
  add column accepts_new boolean not null default true,
  add column max_tenants int not null default 2000,
  add column max_bytes bigint not null default 1099511627776,
  add column provider_ref jsonb not null default '{}',
  add column size_bytes bigint,
  add column size_measured_at timestamptz,
  add column touched_at timestamptz,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now(),
  add constraint databases_kind_check check (kind in ('shared', 'dedicated', 'restore')),
  add constraint databases_host_check check (host in ('neon', 'postgres', 'local')),
  add constraint databases_state_check
    check (state in ('preparing', 'active', 'draining', 'disabled', 'retired')),
  add constraint databases_max_tenants_check check (max_tenants > 0),
  add constraint databases_max_bytes_check check (max_bytes > 0),
  add constraint databases_provider_ref_check check (jsonb_typeof(provider_ref) = 'object');
-- The rows that exist get their times by an update, which logical replication copies: a default made
-- on the spot fills them on the primary and on its standby apart (docs/design/part-31.md 2.4,
-- `pnpm check:migrations`).
update platform.databases set created_at = now(), updated_at = now();

-- The connection URL of each (database, role), sealed with AES-256-GCM (design 2.2; sealing is
-- `packages/db/src/seal.ts`). The migrator owns the table and reads it directly. erp_admin gets
-- the table verbs of schema platform through the default privileges of 0001; they are taken back
-- here, so the staff API cannot read the client's or the migrator's credential (tenancy.md §1.7).
-- erp_client holds nothing on schema platform. Each role reads its own row only, through
-- `platform_api.database_endpoint`.
create table platform.database_credentials (
  database_id text not null references platform.databases (id),
  role text not null,
  sealed text not null,
  key_id text not null,
  updated_at timestamptz not null default now(),
  primary key (database_id, role),
  constraint database_credentials_role_check check (role ~ '^[a-z]{2,16}$')
);
revoke all on platform.database_credentials from erp_admin;

-- Every database that is not retired, by id: what it is, where it runs and whether it takes new
-- tenants. Nothing of its credentials.
create function platform_api.databases_list()
returns table (
  id pg_catalog.text,
  kind pg_catalog.text,
  host pg_catalog.text,
  region pg_catalog.text,
  state pg_catalog.text,
  accepts_new pg_catalog.bool,
  touched_at pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select d.id, d.kind, d.host, d.region, d.state, d.accepts_new, d.touched_at
    from platform.databases d
   where d.state <> 'retired'
   order by d.id
$fn$;

-- The sealed URL of the calling login role for one database, or null. The role is the name of
-- `session_user` (the login role of the connection; `current_user` is the owner inside a definer
-- function) without its `erp_` prefix: erp_client reads the `client` row, erp_admin the `admin`
-- row, erp_<name> the `<name>` row. Any other login name, or no row: null. A role name holds only
-- `[a-z]` (the check of the table), so no login name reaches another role's row.
create function platform_api.database_endpoint(p_database_id pg_catalog.text)
returns pg_catalog.text
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select c.sealed
    from platform.database_credentials c
   where c.database_id = p_database_id
     and pg_catalog.left(session_user::pg_catalog.text, 4) = 'erp_'
     and c.role = pg_catalog.substr(session_user::pg_catalog.text, 5)
$fn$;

revoke all on function platform_api.databases_list() from public;
revoke all on function platform_api.database_endpoint(pg_catalog.text) from public;
grant execute on function platform_api.databases_list() to erp_client, erp_admin;
grant execute on function platform_api.database_endpoint(pg_catalog.text) to erp_client, erp_admin;

-- The other login roles of the app, where they exist (tracks T12H and T01C create them). Never
-- erp_dispatch (tenancy.md §1.8: nothing on platform_api) and never needed by the migrator, which
-- owns the table.
do $grant$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'erp_ops') then
    grant execute on function platform_api.databases_list() to erp_ops;
    grant execute on function platform_api.database_endpoint(pg_catalog.text) to erp_ops;
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'erp_backup') then
    grant execute on function platform_api.databases_list() to erp_backup;
    grant execute on function platform_api.database_endpoint(pg_catalog.text) to erp_backup;
  end if;
end
$grant$;
