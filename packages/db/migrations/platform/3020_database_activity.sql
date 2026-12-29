-- The touch (track TS6C, step TS6CS06; docs/design/part-30.md 2.15 and 3.4): the note that a
-- dedicated tenant database was written to, so its worker knows it is in use and an idle one may
-- sleep. It sets `touched_at` of one row of kind `dedicated` and nothing else (not `updated_at`,
-- which says when an operator changed the row); any other kind or an unknown id: no row changes and
-- no error. Called after the commit of a tenant write by `packages/db/src/touch.ts`. Granted to
-- erp_client and erp_admin, never to erp_dispatch.
create function platform_api.database_touch(p_database_id pg_catalog.text)
returns void
language sql
volatile
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  update platform.databases
     set touched_at = pg_catalog.now()
   where id = p_database_id
     and kind = 'dedicated'
$fn$;

revoke all on function platform_api.database_touch(pg_catalog.text) from public;
grant execute on function platform_api.database_touch(pg_catalog.text) to erp_client, erp_admin;
