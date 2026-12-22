-- Scheduling (track TSCH, docs/design/part-37.md 3 and 5, autobuild/SPEC.md Q37.32): the map from
-- a Calendly route key to the one tenant and connection that holds it, so the open webhook route
-- finds its tenant without trusting the request, and a second tenant cannot take another's
-- bookings by naming the same key. Its own table, not `platform.inbox_routes` (docs/DECISIONS.md),
-- built on that table's pattern (migration 3600). erp_client holds no privilege on the table and
-- reaches it only through the three functions below (docs/HOWTO.md, "How to add a definer
-- function": pg_temp last, every type schema-qualified, granted by name); erp_admin gets the table
-- verbs through the default privileges of 0001 (the tenant deletion removes the tenant's rows).
-- The functions trust the caller with the tenant id (docs/contracts/tenancy.md §3), and each one
-- that writes touches only the rows of the tenant it is given.
create table platform.schedule_hook_routes (
  kind text not null,
  external_id text not null,
  tenant_id uuid not null references platform.tenants (id),
  connection_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (kind, external_id),
  constraint schedule_hook_routes_kind_check check (kind ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint schedule_hook_routes_external_id_len check (char_length(external_id) between 1 and 320)
);
create index schedule_hook_routes_tenant_idx on platform.schedule_hook_routes (tenant_id);

-- Claims the route key for the tenant's connection. Held already by the same tenant and
-- connection: nothing changes. Held by another tenant, or by another connection of this one:
-- `ROUTE_TAKEN`. An unknown or closed tenant: `TENANT_NOT_FOUND`. The tenant row is locked against
-- its deletion; two claims of one free key at once are settled by the primary key (the second
-- waits for the first, then finds the row).
create function platform_api.schedule_route_claim(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_external_id pg_catalog.text,
  p_connection_id pg_catalog.uuid
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  insert into platform.schedule_hook_routes (kind, external_id, tenant_id, connection_id)
  values (p_kind, p_external_id, p_tenant_id, p_connection_id)
  on conflict (kind, external_id) do nothing;
  if found then
    return;
  end if;
  perform 1 from platform.schedule_hook_routes r
    where r.kind = p_kind and r.external_id = p_external_id
      and r.tenant_id = p_tenant_id and r.connection_id = p_connection_id;
  if not found then
    raise exception 'ROUTE_TAKEN';
  end if;
end
$fn$;

-- Releases the tenant's own route: true when a row went. Another tenant's route, or an unknown
-- one: false, nothing changes.
create function platform_api.schedule_route_release(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_external_id pg_catalog.text
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  delete from platform.schedule_hook_routes r
   where r.kind = p_kind and r.external_id = p_external_id and r.tenant_id = p_tenant_id;
  return found;
end
$fn$;

-- The tenant and connection of a route key; no row for an unknown one. Nothing else of the route.
create function platform_api.schedule_route_find(
  p_kind pg_catalog.text,
  p_external_id pg_catalog.text
)
returns table (tenant_id pg_catalog.uuid, connection_id pg_catalog.uuid)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select r.tenant_id, r.connection_id from platform.schedule_hook_routes r
   where r.kind = p_kind and r.external_id = p_external_id
$fn$;

revoke all on function platform_api.schedule_route_claim(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) from public;
revoke all on function platform_api.schedule_route_release(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.schedule_route_find(pg_catalog.text, pg_catalog.text)
  from public;
grant execute on function platform_api.schedule_route_claim(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) to erp_client, erp_admin;
grant execute on function platform_api.schedule_route_release(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.schedule_route_find(pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;
