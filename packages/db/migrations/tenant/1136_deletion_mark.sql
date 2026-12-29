-- The mark that ends the writes of a tenant whose deletion is past its line (chain F, repairs 22;
-- docs/design/part-11.md 2.10; docs/contracts/tenancy.md §1.7, §2.5). One owner function, SECURITY
-- DEFINER, owned by erp_migrator, `execute` for erp_admin only (docs/HOWTO.md, "How to add a
-- definer function"). `hosting.set_state` stays the owner's: this one can only close. It stands in
-- `tenant_fn`, for on a new database this file runs before 3001 makes the schema `hosting`; the body
-- reads `hosting.tenants` only when it is called.
--
-- tenant_fn.close_tenant_writes(p_tenant_id) takes the tenant's hosting lock whole, which every write of an
-- app role holds shared until it ends (`hosting.enter`, 3001): so it waits for the writes under way
-- (as long as the caller's `lock_timeout` allows) and holds off the later ones, which then read
-- the mark and are refused with TENANT_MOVING. It sets the row of that one tenant to `read_only`,
-- from `active` or from no row at all, and answers whether it did. A row in any other state refuses
-- writes already (`read_only`, `incoming`, `moved`, `restored`) and stays as it is: false. Reads of
-- a `read_only` tenant go on, so the deletion can still keep its audit log.
--
-- The row outlives the tenant's others, as a `moved` one does: a process that still knows the
-- tenant's database is refused after the deletion ended too. Nothing an app role may call opens the
-- tenant again; the owner does (docs/RUNBOOK.md, "A deleted workspace put back").
-- `app.tenant_id` is set to the tenant for the statements (the forced policy binds the owner) and put
-- back afterwards, as set_state does. A null tenant is refused: `invalid_argument`.

create function tenant_fn.close_tenant_writes(p_tenant_id pg_catalog.uuid)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_prior pg_catalog.text := coalesce(pg_catalog.current_setting('app.tenant_id', true), '');
  v_count pg_catalog.int4;
begin
  if p_tenant_id is null then
    raise exception 'invalid_argument';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('erp:hosting:' || p_tenant_id::pg_catalog.text, 0));
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  insert into hosting.tenants as t (tenant_id, state)
  values (p_tenant_id, 'read_only')
  on conflict (tenant_id) do update
    set state = 'read_only', changed_at = pg_catalog.now()
    where t.state = 'active';
  get diagnostics v_count = row_count;
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
  return v_count > 0;
end
$fn$;

revoke all on function tenant_fn.close_tenant_writes(pg_catalog.uuid) from public;
grant execute on function tenant_fn.close_tenant_writes(pg_catalog.uuid) to erp_admin;
