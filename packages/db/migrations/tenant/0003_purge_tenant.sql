-- tenant_fn.purge_tenant (docs/contracts/tenancy.md §2.5): deletes every row of one tenant in
-- this database. It runs as the owner, which row-level security binds too, so it sets the
-- tenant for the transaction and puts the earlier value back. Tables are tried in repeated
-- passes so that a table referenced by a foreign key goes after the tables that reference it.
create function tenant_fn.purge_tenant(tenant_id uuid) returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  prior text := coalesce(current_setting('app.tenant_id', true), '');
  pending text[];
  later text[];
  name text;
begin
  select coalesce(array_agg(c.relname::text order by c.relname), '{}') into pending
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p');
  perform set_config('app.tenant_id', purge_tenant.tenant_id::text, true);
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
