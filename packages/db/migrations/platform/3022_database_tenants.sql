-- The tenants of one database (track TS6C, step TS6CS01): what a worker's schedules ask for, in
-- place of a walk over every tenant of the platform with `sweep_tenants`. Ids of `active` tenants
-- whose `database_id` is `p_database_id`, greater than `p_after` (null: from the start),
-- ascending, at most `p_lim`. It answers ids only, which `sweep_tenants` already gives. Granted to
-- erp_client and erp_admin, never to erp_dispatch.
--
-- No tenant has the all-zero id, so it stands for "from the start"; written this way (and not as
-- `p_after is null or ...`) the condition on the id is part of the index scan of
-- `tenants_database_idx` in a generic plan too.
create function platform_api.database_tenants(
  p_database_id pg_catalog.text,
  p_after pg_catalog.uuid,
  p_lim pg_catalog.int4
) returns setof pg_catalog.uuid
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_lim is null or p_lim < 1 or p_lim > 1000 then
    raise exception 'INVALID_LIMIT';
  end if;
  return query
    select t.id from platform.tenants t
     where t.database_id = p_database_id
       and t.status = 'active'
       and t.id > coalesce(p_after, '00000000-0000-0000-0000-000000000000'::pg_catalog.uuid)
     order by t.id
     limit p_lim;
end
$fn$;

revoke all on function
  platform_api.database_tenants(pg_catalog.text, pg_catalog.uuid, pg_catalog.int4) from public;
grant execute on function
  platform_api.database_tenants(pg_catalog.text, pg_catalog.uuid, pg_catalog.int4)
  to erp_client, erp_admin;
