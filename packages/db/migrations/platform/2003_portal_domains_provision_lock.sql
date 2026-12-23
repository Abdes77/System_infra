-- A workspace's subdomain address and a portal name never share a hostname, also when the
-- workspace is made while a portal name is requested (track T20E, step T20ES04; design part 20,
-- 3.3 and 5.4; autobuild/reports/T20ES01.review.md, observation 2).
--
-- Before. `provision_tenant` (body of 0126) inserted the tenant's `subdomain` row of
-- `platform.tenant_domains` without the hostname lock that `domain_request` and
-- `portal_domain_request` take (2002), and without reading `platform.portal_domains`. A hostname
-- that was already a portal name became a workspace address as well, and of a provisioning and a
-- portal request for one hostname at the same time both could commit (neither saw the other's
-- uncommitted row). The reserved parents of `portal_domain_request` hide this only once a
-- subdomain row exists under the same parent domain.
--
-- Now. `provision_tenant` keeps its signature, result, grants and every rule of 0126; once the
-- hostname passed its checks it takes the same transaction-scoped advisory lock on it
-- (`'platform.hostname:' || hostname`) before it reads a domain table, and refuses with
-- `SUBDOMAIN_TAKEN` (its existing error for a hostname in use) a hostname that
-- `platform.portal_domains` holds. Of a provisioning and a portal request for one hostname, the
-- second waits for the first to end and then finds the name taken. A provisioned signup still
-- returns its tenant before any lock. Lock order: the signup row, then the hostname; no other
-- function takes the hostname lock and then a signup row.
--
-- Definer rules as 2002: `pg_temp` last, every type schema-qualified, no backslash, no SQL built
-- from input. `create or replace` keeps the owner and the grants; they are repeated by name.

create or replace function platform_api.provision_tenant(
  p_signup_id pg_catalog.uuid, p_tenant_id pg_catalog.uuid, p_owner_user_id pg_catalog.uuid,
  p_hostname pg_catalog.text
)
returns pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_signup platform.signups;
  v_region pg_catalog.text;
  v_constraint pg_catalog.text;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_signup.status = 'provisioned' then
    return v_signup.tenant_id;
  end if;
  if v_signup.status <> 'paid' then
    raise exception 'SIGNUP_NOT_PAID';
  end if;
  if platform.subdomain_reserved(v_signup.subdomain) then
    raise exception 'RESERVED_SUBDOMAIN';
  end if;
  if exists (select 1 from platform.tenants t where t.subdomain = v_signup.subdomain) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;
  if p_hostname is null or p_hostname <> lower(p_hostname)
     or left(p_hostname, length(v_signup.subdomain) + 1) <> v_signup.subdomain || '.' then
    raise exception 'INVALID_HOSTNAME';
  end if;
  -- The lock of `domain_request` and `portal_domain_request` (2002) on the hostname, then the
  -- portal names: a hostname is a workspace or a portal, never both.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.hostname:' || p_hostname, 0)
  );
  if exists (select 1 from platform.portal_domains d where d.hostname = p_hostname) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;

  select d.region into v_region from platform.databases d where d.id = 'main';
  begin
    insert into platform.tenants
      (id, name, subdomain, status, region, database_id, plan_key, created_at)
    values
      (p_tenant_id, v_signup.company_name, v_signup.subdomain, 'active', v_region, 'main',
       v_signup.plan_key, now());
    insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
    values (p_hostname, p_tenant_id, 'subdomain', 'active', now());
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'tenants_pkey' then
      raise;
    end if;
    raise exception 'SUBDOMAIN_TAKEN';
  end;
  insert into platform.tenant_billing (tenant_id, billing_user_id, updated_at)
  values (p_tenant_id, p_owner_user_id, now());
  update platform.signups s set status = 'provisioned', tenant_id = p_tenant_id
   where s.id = p_signup_id;
  update platform.funnel_events f set tenant_id = p_tenant_id
   where f.signup_id = p_signup_id and f.tenant_id is null;
  return p_tenant_id;
end
$fn$;

revoke all on function platform_api.provision_tenant(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text
) from public;
grant execute on function platform_api.provision_tenant(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text
) to erp_client, erp_admin;
