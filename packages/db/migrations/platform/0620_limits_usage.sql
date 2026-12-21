-- platform_api.usage_now (docs/design/part-06.md 2.12 and 3.2, track T06C): what a quota is measured
-- against. One row per metric that the tenant has in platform.usage_daily over the last 35 days:
-- `latest` is the value of the newest day and `latest_day` that day, `month_sum` the sum from the
-- first day of the current month (UTC) to the newest day. The caller names the tenant and is trusted
-- to have checked it, as with usage_add (docs/contracts/tenancy.md §3); only the named tenant's rows
-- are read. Additive: a new function, nothing else changes.
create or replace function platform_api.usage_now(p_tenant_id pg_catalog.uuid)
returns table (
  metric pg_catalog.text,
  latest pg_catalog.int8,
  latest_day pg_catalog.date,
  month_sum pg_catalog.int8
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  -- The UTC date: no session setting (TimeZone) moves it.
  v_today pg_catalog.date := (now() at time zone 'utc')::pg_catalog.date;
  v_month pg_catalog.date := date_trunc('month', now() at time zone 'utc')::pg_catalog.date;
begin
  return query
    select u.metric,
           (array_agg(u.value order by u.day desc))[1]::pg_catalog.int8,
           max(u.day),
           coalesce(sum(u.value) filter (where u.day >= v_month), 0)::pg_catalog.int8
      from platform.usage_daily u
     where u.tenant_id = p_tenant_id
       and u.day >= v_today - 35
     group by u.metric
     order by u.metric;
end
$fn$;

alter function platform_api.usage_now(pg_catalog.uuid) owner to erp_migrator;
revoke all on function platform_api.usage_now(pg_catalog.uuid) from public;
grant execute on function platform_api.usage_now(pg_catalog.uuid) to erp_client, erp_admin;
