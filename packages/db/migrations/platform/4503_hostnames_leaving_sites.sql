-- The names of websites among the names a deletion waits for (track TWS1). The function of 2091 with
-- `platform.site_domains` (4500) as its third table: the same callers, arguments and columns, `kind`
-- `site`. Only the names of a company's own (`custom`): a website's free address is ours, its wildcard
-- serves it, and its row goes with the workspace.
--
-- Additive: `create or replace` keeps who may run it (erp_client alone).
create or replace function platform_api.hostnames_leaving(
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
        union all
        select s.tenant_id, 'site'::pg_catalog.text, s.hostname, s.status,
               s.requested_at, s.checked_at
          from platform.site_domains s
         where s.kind = 'custom'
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
