-- The connected names of every workspace, whatever its state (keeper's repairs 59; docs/THREAT_MODEL.md,
-- row PD-10). `platform.hostname_holds` (2090) knows a name only once somebody noted it, and only the
-- server can: the database has no key for the hash. The hourly look at a name visits active workspaces
-- alone; the client's job `domain-notes` (packages/server/src/domain-notes.ts) walks this list instead,
-- so that no name that was connected before 2090 stays without its note.
--
-- The names of websites (4500, track TWS1) are among them: only a customer's own, not the free addresses.
-- A later kind of name of a customer's own adds its table here, as in `hostnames_leaving` (4503).
--
-- Additive: one function, no table; no existing function is re-created.

-- The connected names of the next `p_limit` workspaces after `p_after` (null: from the first) that have
-- any and that `p_region` serves (as `sweep_region_tenants`, 3110), in the order of the workspaces' ids;
-- all names of each. A name that is only asked for is not among them.
create function platform_api.hostnames_connected(
  p_region pg_catalog.text, p_after pg_catalog.uuid, p_limit pg_catalog.int4
)
returns table (tenant_id pg_catalog.uuid, hostname pg_catalog.text)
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
    with named as (
      select d.tenant_id, d.hostname
        from platform.tenant_domains d
       where d.kind = 'custom' and d.status = 'active'
      union all
      select p.tenant_id, p.hostname
        from platform.portal_domains p
       where p.status = 'active'
      union all
      select s.tenant_id, s.hostname
        from platform.site_domains s
       where s.kind = 'custom' and s.status = 'active'
    ), page as (
      select t.id
        from platform.tenants t
       where t.region = any (v_regions) and (p_after is null or t.id > p_after)
         and t.id in (select n.tenant_id from named n)
       order by t.id
       limit p_limit
    )
    select n.tenant_id, n.hostname
      from page join named n on n.tenant_id = page.id
     order by n.tenant_id, n.hostname;
end
$fn$;

-- erp_admin too: 0001 gives it every new function of the schema by default.
revoke all on function platform_api.hostnames_connected(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.int4
) from public, erp_admin;
grant execute on function platform_api.hostnames_connected(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.int4
) to erp_client;
