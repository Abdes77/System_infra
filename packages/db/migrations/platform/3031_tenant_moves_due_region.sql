-- The moves of one region whose notice is still to be sent (track TS6D, step TS6DS12, docs/design/
-- part-30.md 2.22, docs/design/part-31.md 2.19). `tenant_moves_due_notices` (3030) answers those of
-- every region, the nearest window first, and a deployment passes those of another region by without
-- marking them: a page full of them held back every notice of this one until their windows were over.
-- This function limits the page to the tenants `p_region` serves, by the rule of
-- `sweep_region_tenants` (3110). The old one stays for a release that still runs.
-- plpgsql, so that `platform.serving_region` is looked up when it is called: on a new database this
-- file runs before 3110, which makes it.
create function platform_api.tenant_moves_due_notices_region(
  p_region pg_catalog.text,
  p_limit pg_catalog.int4
)
returns table (
  id pg_catalog.uuid,
  tenant_id pg_catalog.uuid,
  window_at pg_catalog.timestamptz,
  expected_minutes pg_catalog.int4
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_regions pg_catalog.text[];
begin
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'INVALID_LIMIT';
  end if;
  -- The region ids it serves, read once; `p_region` is among the ids asked because a region without
  -- a row serves itself.
  select pg_catalog.array_agg(k.id) into v_regions
    from (select r.id from platform.regions r union select p_region) k
   where platform.serving_region(k.id) = p_region;
  return query
    select m.id, m.tenant_id, m.window_at, m.expected_minutes
      from platform.tenant_moves m
      join platform.tenants t on t.id = m.tenant_id
     where t.region = any (v_regions)
       and m.state in ('scheduled', 'copying', 'ready')
       and m.notice_sent_at is null
       and m.window_at > pg_catalog.now()
       and (m.expected_minutes is not null
            or m.created_at < pg_catalog.now() - '1 hour'::pg_catalog.interval)
     order by m.window_at, m.id
     limit p_limit;
end
$fn$;

revoke all on function platform_api.tenant_moves_due_notices_region(pg_catalog.text, pg_catalog.int4)
  from public;
grant execute on function platform_api.tenant_moves_due_notices_region(
  pg_catalog.text, pg_catalog.int4) to erp_client, erp_admin;
