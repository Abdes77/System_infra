-- Hardens the two functions of a tenant database that are SECURITY DEFINER or set a search_path
-- (0001, 0003; track TSEC1, QSEC1.1 and QSEC1.2) against the caller's temporary schema. Their
-- rules, arguments, results and grants are unchanged.
--
-- 1. The search path. Without pg_temp in the path PostgreSQL searches the caller's temporary
--    schema first for a relation or TYPE name, and a caller who created the type `pg_temp.text`
--    with a cast of its own had that cast's function run inside the function as its owner,
--    erp_migrator. The path is `pg_catalog, pg_temp` for both: pg_temp named last is searched
--    last. purge_tenant had it already; protect had `pg_catalog` alone.
-- 2. Type names. Every type name in the arguments and bodies below is written with its schema
--    (`pg_catalog.text`), in the declarations, in the casts and inside the policy text protect
--    executes, so no name in them is looked up in the temporary schema at all.
--
-- `create or replace` keeps the owner and the grants; the grant of 0003 is restated by name all
-- the same (protect has none: only its owner may run it). As in T14R's
-- 1401_money_fx_rates_qualified_types.sql.

-- From 0001: protects one table of schema tenant (docs/contracts/tenancy.md §2.2).
create or replace function tenant_fn.protect(tbl pg_catalog.regclass) returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, pg_temp
as $fn$
begin
  execute format('alter table %s enable row level security', tbl);
  execute format('alter table %s force row level security', tbl);
  execute format(
    'create policy tenant_isolation on %s for all to public '
    || 'using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::pg_catalog.uuid) '
    || 'with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::pg_catalog.uuid)',
    tbl);
end
$fn$;

-- From 0003: deletes every row of one tenant in this database (docs/contracts/tenancy.md §2.5).
create or replace function tenant_fn.purge_tenant(tenant_id pg_catalog.uuid) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  prior pg_catalog.text := coalesce(current_setting('app.tenant_id', true), '');
  pending pg_catalog.text[];
  later pg_catalog.text[];
  name pg_catalog.text;
begin
  select coalesce(array_agg(c.relname::pg_catalog.text order by c.relname), '{}') into pending
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p');
  perform set_config('app.tenant_id', purge_tenant.tenant_id::pg_catalog.text, true);
  while coalesce(array_length(pending, 1), 0) > 0 loop
    later := '{}';
    foreach name in array pending loop
      begin
        execute format('delete from tenant.%I t where t.tenant_id = $1', name)
          using purge_tenant.tenant_id;
      exception when foreign_key_violation then
        later := later || name;
      end;
    end loop;
    if coalesce(array_length(later, 1), 0) = coalesce(array_length(pending, 1), 0) then
      raise exception 'purge_tenant: cannot delete from %', later;
    end if;
    pending := later;
  end loop;
  perform set_config('app.tenant_id', prior, true);
end
$fn$;

grant execute on function tenant_fn.purge_tenant(uuid) to erp_admin;
