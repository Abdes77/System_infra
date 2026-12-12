-- Unified inbox (track TINB, docs/design/part-36.md 4.1 and D4): the map from a provider's account
-- id (a mailbox, a phone number id, a page id, a widget key) to the one tenant and channel that
-- holds it, so a webhook that names only the account finds its tenant, and a second tenant cannot
-- take another's messages by naming the same account. erp_client holds no privilege on the table
-- and reaches it only through the four functions below (docs/HOWTO.md, "How to add a definer
-- function": pg_temp last, every type schema-qualified, granted by name); erp_admin gets the table
-- verbs through the default privileges of 0001 (the tenant deletion removes the tenant's rows).
-- The functions trust the caller with the tenant id (docs/contracts/tenancy.md §3), and each one
-- that writes touches only the rows of the tenant it is given.
create table platform.inbox_routes (
  kind text not null,
  external_id text not null,
  tenant_id uuid not null references platform.tenants (id),
  channel_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (kind, external_id),
  constraint inbox_routes_kind_check check (kind ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint inbox_routes_external_id_len check (char_length(external_id) between 1 and 320)
);
create index inbox_routes_tenant_idx on platform.inbox_routes (tenant_id);

-- Claims the account for the tenant's channel. Held already by the same tenant and channel:
-- nothing changes. Held by another tenant, or by another channel of this one: `ROUTE_TAKEN`. An
-- unknown or closed tenant: `TENANT_NOT_FOUND`. The tenant row is locked against its deletion;
-- two claims of one free account at once are settled by the primary key (the second waits for the
-- first, then finds the row).
create function platform_api.inbox_route_claim(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_external_id pg_catalog.text,
  p_channel_id pg_catalog.uuid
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
  insert into platform.inbox_routes (kind, external_id, tenant_id, channel_id)
  values (p_kind, p_external_id, p_tenant_id, p_channel_id)
  on conflict (kind, external_id) do nothing;
  if found then
    return;
  end if;
  perform 1 from platform.inbox_routes r
    where r.kind = p_kind and r.external_id = p_external_id
      and r.tenant_id = p_tenant_id and r.channel_id = p_channel_id;
  if not found then
    raise exception 'ROUTE_TAKEN';
  end if;
end
$fn$;

-- Releases the tenant's own route: true when a row went. Another tenant's route, or an unknown
-- one: false, nothing changes.
create function platform_api.inbox_route_release(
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
  delete from platform.inbox_routes r
   where r.kind = p_kind and r.external_id = p_external_id and r.tenant_id = p_tenant_id;
  return found;
end
$fn$;

-- The tenant and channel of an account; no row for an unknown one. Nothing else of the route.
create function platform_api.inbox_route_find(p_kind pg_catalog.text, p_external_id pg_catalog.text)
returns table (tenant_id pg_catalog.uuid, channel_id pg_catalog.uuid)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select r.tenant_id, r.channel_id from platform.inbox_routes r
   where r.kind = p_kind and r.external_id = p_external_id
$fn$;

-- The tenant's routes, by kind and account (the reconcile job compares them with its channels).
create function platform_api.inbox_routes_of(p_tenant_id pg_catalog.uuid)
returns table (
  kind pg_catalog.text,
  external_id pg_catalog.text,
  channel_id pg_catalog.uuid,
  created_at pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select r.kind, r.external_id, r.channel_id, r.created_at from platform.inbox_routes r
   where r.tenant_id = p_tenant_id
   order by r.kind, r.external_id
$fn$;

revoke all on function platform_api.inbox_route_claim(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) from public;
revoke all on function platform_api.inbox_route_release(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.inbox_route_find(pg_catalog.text, pg_catalog.text) from public;
revoke all on function platform_api.inbox_routes_of(pg_catalog.uuid) from public;
grant execute on function platform_api.inbox_route_claim(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) to erp_client, erp_admin;
grant execute on function platform_api.inbox_route_release(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.inbox_route_find(pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.inbox_routes_of(pg_catalog.uuid) to erp_client, erp_admin;
