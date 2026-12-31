-- Two repairs of the security review of track TS7B (step TS7BS17, findings F2 and F6;
-- docs/design/part-31.md 2.18).
--   * `platform_api.database_region`: the region of a database whatever its state. `databases_list`
--     leaves a retired database out, so a process started after a database of another region was
--     retired knew nothing of it and took it, when its environment still named it, for a database
--     of the control plane.
--   * `erp_admin` no longer deletes a row of `platform.databases`: the trigger
--     `databases_region_fixed` (3111) holds against an update, while a row deleted and inserted
--     again under the same id could name another region, and a process remembers a region without
--     an expiry. No staff code deletes one; a database that goes is retired, and its id is never
--     used again.

-- Null for an id without a row. Ids are compared in lower case, as the environment's names are.
create function platform_api.database_region(p_database_id pg_catalog.text)
returns pg_catalog.text
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select d.region
    from platform.databases d
   where pg_catalog.lower(d.id) = pg_catalog.lower(p_database_id)
   order by d.id
   limit 1
$fn$;

revoke all on function platform_api.database_region(pg_catalog.text) from public;
grant execute on function platform_api.database_region(pg_catalog.text) to erp_client, erp_admin;

revoke delete on platform.databases from erp_admin;
