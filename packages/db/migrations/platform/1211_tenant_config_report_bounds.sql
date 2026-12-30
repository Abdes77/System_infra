-- The bounds of a report of a tenant's published configuration, and who counts as the staff side
-- (track T12H). The function of 1202 again, with the same signature, owner and grants. New:
-- - `INVALID_CONFIG_REPORT` also for more than 64 pins, for pins of more than 16,384 bytes as text
--   and for a time that is not finite. The client role executes the function for any tenant, and
--   the staff pages read what it wrote.
-- - A reporter is of the staff side when the role that signed in may execute `staff_reach_seen`,
--   which no client role may (1202). The name `erp_client` is not compared any more: every login
--   without that right is a client, a member of `erp_client` too. A membership is not asked,
--   because the maker of a role stays a member of it.
create or replace function platform_api.tenant_config_report(
  p_tenant_id pg_catalog.uuid,
  p_version pg_catalog.int4,
  p_pins pg_catalog.jsonb,
  p_published_at pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_staff pg_catalog.bool := has_function_privilege(
    session_user, 'platform_api.staff_reach_seen(pg_catalog.text)', 'EXECUTE');
begin
  if p_version is null or p_version < 0
     or jsonb_typeof(p_pins) is distinct from 'array'
     or not isfinite(p_published_at) then
    raise exception 'INVALID_CONFIG_REPORT';
  end if;
  -- Only of an array: `jsonb_array_length` fails on anything else.
  if jsonb_array_length(p_pins) > 64 or octet_length(p_pins::pg_catalog.text) > 16384 then
    raise exception 'INVALID_CONFIG_REPORT';
  end if;

  perform 1 from platform.tenants t where t.id = p_tenant_id for key share;
  if not found then
    return;
  end if;

  insert into platform.tenant_config_state as s (
    tenant_id, published_version, pins, published_at, reported_at, reported_by
  )
  values (
    p_tenant_id, p_version, p_pins, p_published_at, now(), session_user::pg_catalog.text
  )
  on conflict (tenant_id) do update
     set published_version = excluded.published_version,
         pins = excluded.pins,
         published_at = excluded.published_at,
         reported_at = excluded.reported_at,
         reported_by = excluded.reported_by
   where v_staff
      or s.published_version < excluded.published_version;
end
$fn$;
