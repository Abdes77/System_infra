-- Schemas of a tenant database, their grants (docs/contracts/tenancy.md §1.4, §1.7) and the
-- helper that protects a table (§2.2). Every later migration that creates a table in `tenant`
-- calls tenant_fn.protect on it in the same file.
alter default privileges for role erp_migrator revoke execute on functions from public;

create schema tenant;
create schema tenant_fn;

grant usage on schema tenant to erp_client, erp_admin;
grant usage on schema tenant_fn to erp_admin;

-- Data tables: SELECT, INSERT, UPDATE, DELETE for both app roles. A table that must be
-- narrower (audit_log, config_versions) revokes in its own migration.
alter default privileges for role erp_migrator in schema tenant
  grant select, insert, update, delete on tables to erp_client, erp_admin;

create function tenant_fn.protect(tbl regclass) returns void
language plpgsql
set search_path = pg_catalog
as $fn$
begin
  execute format('alter table %s enable row level security', tbl);
  execute format('alter table %s force row level security', tbl);
  execute format(
    'create policy tenant_isolation on %s for all to public '
    || 'using (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid) '
    || 'with check (tenant_id = nullif(current_setting(''app.tenant_id'', true), '''')::uuid)',
    tbl);
end
$fn$;
