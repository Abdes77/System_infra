-- Two tables of the platform database for the background work of the staff side (track T12H,
-- docs/design/part-12.md 3.1), each written only by its function. Nothing uses them yet.
--
-- The functions follow docs/HOWTO.md, "How to add a definer function": pg_temp last, every type
-- with its schema, granted by name, never overloaded. In a definer function current_user is the
-- owner; session_user is the role that signed in, and who reports is read from there alone.

-- The configuration each tenant has published, as it was last reported: what the staff pages show
-- without opening a tenant database. A tenant without a row was never reported. `reported_by` is
-- the login role of the report that stands. The default privileges of 0001 give erp_admin the
-- table verbs; it keeps only the reading, so no row stands under a name its reporter did not have.
-- The row goes with its tenant.
create table platform.tenant_config_state (
  tenant_id uuid primary key references platform.tenants (id) on delete cascade,
  published_version int not null,
  -- The pins of that version, as `tenant.config_versions.pins` holds them.
  pins jsonb not null,
  published_at timestamptz,
  reported_at timestamptz not null default now(),
  reported_by text not null,
  constraint tenant_config_state_version_check check (published_version >= 0),
  constraint tenant_config_state_pins_check check (jsonb_typeof(pins) = 'array')
);
revoke all on platform.tenant_config_state from public, erp_client, erp_admin;
grant select on platform.tenant_config_state to erp_admin;

-- Which login role of the staff side worked on which tenant database, and when first and last: the
-- evidence by which the operator sees that a host still works there as the old role. No foreign
-- key: a host also reaches databases that only its environment names, which have no row in
-- platform.databases.
create table platform.staff_reach_use (
  database_id text not null,
  role text not null,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (database_id, role)
);
revoke all on platform.staff_reach_use from public, erp_client, erp_admin;
grant select on platform.staff_reach_use to erp_admin;

-- Reports the published configuration of a tenant. It trusts the caller with the tenant id, as the
-- other functions of platform_api do (docs/contracts/tenancy.md §3), so SQL run as erp_client can
-- report for any tenant. The bound: a report of erp_client replaces only a lower version, and a
-- report of any other role always replaces the row, so a wrong report of the client lives until the
-- next report of the staff side and no longer. `INVALID_CONFIG_REPORT` for a version that is null or
-- below 0 and for pins that are no array; an unknown tenant: nothing is written (as
-- `record_type_move_report`); the tenant row is held against its deletion meanwhile.
create function platform_api.tenant_config_report(
  p_tenant_id pg_catalog.uuid,
  p_version pg_catalog.int4,
  p_pins pg_catalog.jsonb,
  p_published_at pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_version is null or p_version < 0
     or jsonb_typeof(p_pins) is distinct from 'array' then
    raise exception 'INVALID_CONFIG_REPORT';
  end if;

  perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
  if not found then
    return;
  end if;

  insert into platform.tenant_config_state as s (
    tenant_id, published_version, pins, published_at, reported_at, reported_by
  )
  values (
    p_tenant_id, p_version, p_pins, p_published_at, now(), session_user::pg_catalog.text
  )
  on conflict (tenant_id) do update
     set published_version = excluded.published_version,
         pins = excluded.pins,
         published_at = excluded.published_at,
         reported_at = excluded.reported_at,
         reported_by = excluded.reported_by
   where session_user <> 'erp_client'
      or s.published_version < excluded.published_version;
end
$fn$;

-- Notes that the calling login role works on a tenant database now: its first call makes the row,
-- each later one moves `last_at`. The role is who signed in, never an argument, so no role leaves a
-- trace under the name of another. `INVALID_DATABASE_ID` for what cannot be a database id.
create function platform_api.staff_reach_seen(p_database_id pg_catalog.text)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_database_id is null or p_database_id !~ '^[a-z0-9_]{1,63}$' then
    raise exception 'INVALID_DATABASE_ID';
  end if;

  insert into platform.staff_reach_use as u (database_id, role, first_at, last_at)
  values (p_database_id, session_user::pg_catalog.text, now(), now())
  on conflict (database_id, role) do update
     set last_at = greatest(u.last_at, excluded.last_at);
end
$fn$;

revoke all on function platform_api.tenant_config_report(
  pg_catalog.uuid, pg_catalog.int4, pg_catalog.jsonb, pg_catalog.timestamptz) from public;
revoke all on function platform_api.staff_reach_seen(pg_catalog.text) from public, erp_client;
grant execute on function platform_api.tenant_config_report(
  pg_catalog.uuid, pg_catalog.int4, pg_catalog.jsonb, pg_catalog.timestamptz)
  to erp_client, erp_admin;
grant execute on function platform_api.staff_reach_seen(pg_catalog.text) to erp_admin;
