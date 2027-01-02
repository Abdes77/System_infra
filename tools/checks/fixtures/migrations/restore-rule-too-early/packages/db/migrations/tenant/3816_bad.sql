create or replace function tenant_fn.rule_of_restore(p_table pg_catalog.text) returns pg_catalog.text
language sql
stable
set search_path = pg_catalog, pg_temp
as $fn$
  select case when pg_catalog.has_table_privilege(staff_reach.staff_role(), 'tenant.' || p_table, 'INSERT')
              then 'replace' else 'refuse' end
$fn$;
