-- The sealed `dispatch` credential of one tenant database (track TS6C, step TS6CS07, SPEC Q30.41),
-- for the processes that run the job queue. `erp_dispatch` holds nothing on schema platform_api
-- (tenancy.md §1.8), so it cannot read its own row through `database_endpoint`: the process reads it
-- with the role it already has on the platform, and opens it with DATABASE_SECRET_KEYS.
--
-- The role is a constant: no argument and no login name reaches another role's row. A database of
-- kind `restore` answers null, whatever row it has: a restored copy holds the pointers and jobs of
-- the time it was copied, and no queue may ever run them. No row: null. Granted to erp_client and
-- erp_admin, never to erp_dispatch.
create function platform_api.dispatch_endpoint(p_database_id pg_catalog.text)
returns pg_catalog.text
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select c.sealed
    from platform.database_credentials c
    join platform.databases d on d.id = c.database_id
   where c.database_id = p_database_id
     and c.role = 'dispatch'
     and d.kind <> 'restore'
$fn$;

revoke all on function platform_api.dispatch_endpoint(pg_catalog.text) from public;
grant execute on function platform_api.dispatch_endpoint(pg_catalog.text) to erp_client, erp_admin;
