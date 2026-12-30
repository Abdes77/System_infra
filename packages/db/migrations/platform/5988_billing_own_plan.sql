-- The present plan of a workspace (track TUI08, step TUI08S14, second reading). Additive; it replaces
-- nothing.
--
-- `billing.checkout`, `billing.preview` and `billing.change` sell what `plans_public` lists: active and
-- public plans. A workspace on another plan (put there by staff, by a trial without card or by an offer,
-- or on a plan that was public once) could then neither pay for it nor change its seats. The client role
-- reads no plan, so this function answers what the check (packages/server/src/billing/sale.ts) and the
-- list of `billing.plans` need of that one plan: whether it is still active, its seat bounds and its
-- feature keys. Not its name or description: staff wrote those of a plan that is not public for
-- themselves (packages/server/src/billing/plan-names.ts).
--
-- By tenant id only, which the server passes: a caller names no plan, so nothing is learnt of another.
-- No row for an unknown tenant. Security definer, `pg_temp` last in the search_path, every table and
-- type named with its schema, no dynamic SQL, executable by name only.

create function platform_api.tenant_own_plan(p_tenant_id pg_catalog.uuid)
returns table (
  key pg_catalog.text,
  active pg_catalog.bool,
  seat_min pg_catalog.int4,
  seat_max pg_catalog.int4,
  features pg_catalog.text[]
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select p.key, p.status = 'active', p.seat_min, p.seat_max,
         array(select pf.feature_key from platform.plan_features pf
                where pf.plan_key = p.key order by pf.feature_key)
    from platform.tenants t
    join platform.plans p on p.key = t.plan_key
   where t.id = p_tenant_id
$fn$;

revoke all on function platform_api.tenant_own_plan(pg_catalog.uuid) from public;
grant execute on function platform_api.tenant_own_plan(pg_catalog.uuid) to erp_client, erp_admin;
