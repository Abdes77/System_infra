-- The two functions through which a tenant's process reads the brake of the test engine (4320;
-- docs/HOWTO.md, "How to add a definer function": pg_temp last, every type schema-qualified,
-- granted by name). Both only read.

-- The row of `p_kind` when there is one, and the row of every family that has one, in one
-- statement, so that the caller sees one state of the list and decides the family in code. A row
-- with `rev` 0 reads like no row. Never who confirmed the limits, a reason or the history. The
-- table names no tenant.
create function platform_api.experiment_policy(p_kind pg_catalog.text)
returns table (
  kind pg_catalog.text,
  mode pg_catalog.text,
  limits pg_catalog.jsonb,
  limits_rev pg_catalog.int4,
  confirmed pg_catalog.bool,
  rev pg_catalog.int4
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select k.kind, k.mode, k.limits, k.limits_rev, k.confirmed_at is not null, k.rev
    from platform.experiment_kinds k
   where k.kind = p_kind or k.kind like 'family:%'
   order by k.kind
$fn$;

-- How often each limit refused each version of one test of one tenant, from the day `p_since` on.
-- Only rows that name both the tenant and the test: another tenant's id or test answers nothing,
-- and so does a null tenant (staff read the platform's own rows themselves). Not in design 7.5:
-- the rules need the refusals of the counted limits (`most`), the tenant's hourly job runs as
-- the client role, and "the platform only gets the count" (Q43.306), so the count is read back
-- here. The caller is trusted with the tenant id (docs/contracts/tenancy.md §3).
create function platform_api.experiment_touch_counts(
  p_tenant pg_catalog.uuid,
  p_test pg_catalog.uuid,
  p_since pg_catalog.date
)
returns table (version pg_catalog.text, code pg_catalog.text, refused pg_catalog.int8)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select t.version, t.code, sum(t.count)::pg_catalog.int8
    from platform.experiment_touches t
   where t.tenant_id = p_tenant and t.test_id = p_test and t.day >= p_since
   group by t.version, t.code
   order by t.version, t.code
$fn$;

revoke all on function platform_api.experiment_policy(pg_catalog.text) from public;
revoke all on function platform_api.experiment_touch_counts(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.date
) from public;
grant execute on function platform_api.experiment_policy(pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.experiment_touch_counts(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.date
) to erp_client, erp_admin;
