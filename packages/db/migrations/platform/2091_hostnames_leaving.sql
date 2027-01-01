-- The names a deletion waits for (chain E, DOM-D1). The staff process that deletes a workspace has no
-- access to the hosting, so its deletion holds in the phase `names`, after the workspace's data is
-- gone and before the rows that name its domains go. The client's job `domain-release`
-- (packages/server/src/domain-release.ts) asks here which names those are and takes each off the
-- hosting, then removes its row with `domain_deactivate` or `portal_domain_deactivate`.
--
-- A later kind of name of a customer's own adds its table here, in `ownNames` of
-- packages/server-admin/src/lifecycle/names.ts, and in the job.
--
-- Additive: one function, no table; no existing function is re-created.

-- At most `p_limit` names of the workspaces that `p_region` serves (as `sweep_region_tenants`, 3110)
-- and whose deletion holds in that phase; the one looked at longest ago first, so that a name the
-- hosting does not give up keeps no other from its turn. Nothing of any other workspace, closed or not.
create function platform_api.hostnames_leaving(
  p_region pg_catalog.text, p_limit pg_catalog.int4
)
returns table (
  tenant_id pg_catalog.uuid, kind pg_catalog.text, hostname pg_catalog.text,
  status pg_catalog.text, requested_at pg_catalog.timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_regions pg_catalog.text[];
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'INVALID_LIMIT';
  end if;
  select array_agg(k.id) into v_regions
    from (select r.id from platform.regions r union select p_region) k
   where platform.serving_region(k.id) = p_region;
  return query
    select n.tenant_id, n.kind, n.hostname, n.status, n.requested_at
      from (
        select d.tenant_id, 'workspace'::pg_catalog.text as kind, d.hostname, d.status,
               d.requested_at, d.checked_at
          from platform.tenant_domains d
         where d.kind = 'custom'
        union all
        select p.tenant_id, 'portal'::pg_catalog.text, p.hostname, p.status,
               p.requested_at, p.checked_at
          from platform.portal_domains p
      ) n
      join platform.tenants t on t.id = n.tenant_id
     where t.status = 'closed' and t.region = any (v_regions)
       and exists (
         select 1 from platform.tenant_operations o
          where o.tenant_id = t.id and o.kind = 'delete' and o.state = 'running'
            and o.cursor ->> 'phase' = 'names'
       )
     order by n.checked_at nulls first, n.hostname
     limit p_limit;
end
$fn$;

-- erp_admin too: 0001 gives it every new function of the schema by default.
revoke all on function platform_api.hostnames_leaving(pg_catalog.text, pg_catalog.int4)
  from public, erp_admin;
grant execute on function platform_api.hostnames_leaving(pg_catalog.text, pg_catalog.int4)
  to erp_client;
