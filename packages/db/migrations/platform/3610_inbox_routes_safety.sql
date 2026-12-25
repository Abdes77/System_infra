-- Unified inbox, track TINB2 (step TINB2S15a; autobuild/SPEC.md "Must-close points handed over by
-- TINB", items 3 and 4; docs/design/part-36.md D4 and 4.1). Two changes to the route functions of
-- 3600_inbox_routes.sql (docs/HOWTO.md, "How to add a definer function": pg_temp last, every type
-- schema-qualified, granted by name):
--
-- 1. `inbox_route_find` answers a route only for a tenant that is not refused. Refused means the
--    tenant's status is not `active` (a closed workspace) or its billing stage is `shut` (a
--    suspended workspace: `platform_api.billing_stage` of 0103, the stage the API refuses with
--    `stageRefusal`). A refused tenant's account is then unknown to the webhook, like an account
--    no tenant holds. The stage is computed by `billing_stage` itself, never a second time here.
--    Same signature, search_path, answer shape and grants as in 3600.
-- 2. `inbox_route_release_channel` releases the tenant's route only while it still names the given
--    channel, so a release decided on an earlier read (the reconcile job, a channel's removal)
--    never deletes a route claimed meanwhile for another channel of the same account.
--
-- Both read the platform schema only; no tenant schema is joined.

-- The tenant and channel of an account; no row for an unknown one, nor for a closed or shut tenant.
-- Nothing else of the route.
create or replace function platform_api.inbox_route_find(
  p_kind pg_catalog.text,
  p_external_id pg_catalog.text
)
returns table (tenant_id pg_catalog.uuid, channel_id pg_catalog.uuid)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select r.tenant_id, r.channel_id
    from platform.inbox_routes r
    join platform.tenants t on t.id = r.tenant_id
   where r.kind = p_kind and r.external_id = p_external_id
     and t.status = 'active'
     and (select s.stage from platform_api.billing_stage(r.tenant_id) s) <> 'shut'
$fn$;

-- Releases the tenant's own route while it names `p_channel_id`: true when a row went. Another
-- tenant's route, a route of another channel, or an unknown one: false, nothing changes.
create function platform_api.inbox_route_release_channel(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_external_id pg_catalog.text,
  p_channel_id pg_catalog.uuid
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  delete from platform.inbox_routes r
   where r.kind = p_kind and r.external_id = p_external_id
     and r.tenant_id = p_tenant_id and r.channel_id = p_channel_id;
  return found;
end
$fn$;

revoke all on function platform_api.inbox_route_find(pg_catalog.text, pg_catalog.text) from public;
revoke all on function platform_api.inbox_route_release_channel(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) from public;
grant execute on function platform_api.inbox_route_find(pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.inbox_route_release_channel(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) to erp_client, erp_admin;
