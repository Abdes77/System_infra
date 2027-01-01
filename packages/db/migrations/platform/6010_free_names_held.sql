-- The free address of a website is held as a customer's own name is (track TWS1; docs/THREAT_MODEL.md,
-- row PD-10): `platform.hostname_holds` (2090) has it from the making of the site on, without an end, and
-- it is given to no other workspace (`claimSiteSubdomain`, packages/server/src/sites/domains.ts). The job
-- `domain-notes` notes the connected names again each hour, so it has to read the free addresses too.
-- It cannot see here whether the site of an address was made, which the tenant's database knows: the
-- address of one that was not may be noted for its workspace before the job `sites.clean` gives it back.
--
-- Additive: `hostnames_connected` with the body of 6001, the websites' names of both kinds in place of
-- the customer's own alone; `create or replace` keeps its grants.

-- The connected names of the next `p_limit` workspaces after `p_after` (null: from the first) that have
-- any and that `p_region` serves (as `sweep_region_tenants`, 3110), in the order of the workspaces' ids;
-- all names of each. A name that is only asked for is not among them.
create or replace function platform_api.hostnames_connected(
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
       where s.status = 'active'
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
