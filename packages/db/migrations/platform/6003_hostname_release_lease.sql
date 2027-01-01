-- One run at a time takes a name of a deleted workspace off the hosting (keeper's repairs 64). The
-- client's job `domain-release` (packages/server/src/domain-release.ts) runs in several processes. A
-- run leases the name before it asks the hosting, and only the holder of a lease that still stands ends
-- the row; until then the row keeps the name from everybody else. The lease lives in the row of the
-- name, so it goes with it and a later row of the same name has none.
--
-- Additive: two columns without a default on each of the three tables, two functions; no existing
-- function is re-created. None of these columns is granted or answered to anybody.
alter table platform.tenant_domains
  add column release_lease uuid,
  add column release_until timestamptz;
alter table platform.portal_domains
  add column release_lease uuid,
  add column release_until timestamptz;
alter table platform.site_domains
  add column release_lease uuid,
  add column release_until timestamptz;

-- Leases the name for `p_seconds`: true when it is still a name its workspace's deletion waits for (as
-- `hostnames_leaving`, 4503) and nobody has a lease of it that stands. A lease is never given back: one
-- that is not followed by `hostname_release_end` runs out.
create function platform_api.hostname_release_begin(
  p_tenant_id pg_catalog.uuid, p_kind pg_catalog.text, p_hostname pg_catalog.text,
  p_lease pg_catalog.uuid, p_seconds pg_catalog.int4
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz;
  v_until pg_catalog.timestamptz;
begin
  if p_kind is null or p_kind not in ('workspace', 'portal', 'site') or p_lease is null
     or p_seconds is null or p_seconds < 1 or p_seconds > 600 then
    raise exception 'INVALID_LEASE';
  end if;
  if not exists (
    select 1 from platform.tenants t
      join platform.tenant_operations o on o.tenant_id = t.id
     where t.id = p_tenant_id and t.status = 'closed'
       and o.kind = 'delete' and o.state = 'running' and o.cursor ->> 'phase' = 'names'
  ) then
    return false;
  end if;
  v_now := pg_catalog.clock_timestamp();
  v_until := v_now + pg_catalog.make_interval(secs => p_seconds);
  if p_kind = 'workspace' then
    update platform.tenant_domains d set release_lease = p_lease, release_until = v_until
     where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.kind = 'custom'
       and (d.release_until is null or d.release_until <= v_now);
  elsif p_kind = 'portal' then
    update platform.portal_domains d set release_lease = p_lease, release_until = v_until
     where d.tenant_id = p_tenant_id and d.hostname = p_hostname
       and (d.release_until is null or d.release_until <= v_now);
  else
    update platform.site_domains d set release_lease = p_lease, release_until = v_until
     where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.kind = 'custom'
       and (d.release_until is null or d.release_until <= v_now);
  end if;
  return found;
end
$fn$;

-- Ends the name as the `deactivate` function of its kind does, if the lease `p_lease` still stands;
-- false otherwise, and then nothing is deleted.
create function platform_api.hostname_release_end(
  p_tenant_id pg_catalog.uuid, p_kind pg_catalog.text, p_hostname pg_catalog.text,
  p_lease pg_catalog.uuid
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_lease pg_catalog.uuid;
  v_until pg_catalog.timestamptz;
begin
  if p_kind = 'workspace' then
    select d.release_lease, d.release_until into v_lease, v_until from platform.tenant_domains d
     where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.kind = 'custom' for update;
  elsif p_kind = 'portal' then
    select d.release_lease, d.release_until into v_lease, v_until from platform.portal_domains d
     where d.tenant_id = p_tenant_id and d.hostname = p_hostname for update;
  elsif p_kind = 'site' then
    select d.release_lease, d.release_until into v_lease, v_until from platform.site_domains d
     where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.kind = 'custom' for update;
  end if;
  -- Read after the row was locked: whoever waited for it waited in the lease's time.
  if v_lease is distinct from p_lease or p_lease is null
     or v_until <= pg_catalog.clock_timestamp() then
    return false;
  end if;
  if p_kind = 'workspace' then
    perform platform_api.domain_deactivate(p_tenant_id, p_hostname);
  elsif p_kind = 'portal' then
    perform platform_api.portal_domain_deactivate(p_tenant_id, p_hostname);
  else
    perform platform_api.site_domain_deactivate(p_tenant_id, p_hostname);
  end if;
  return true;
end
$fn$;

-- erp_admin too: 0001 gives it every new function of the schema by default.
revoke all on function platform_api.hostname_release_begin(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid, pg_catalog.int4
) from public, erp_admin;
revoke all on function platform_api.hostname_release_end(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) from public, erp_admin;
grant execute on function platform_api.hostname_release_begin(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid, pg_catalog.int4
) to erp_client;
grant execute on function platform_api.hostname_release_end(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.uuid
) to erp_client;
