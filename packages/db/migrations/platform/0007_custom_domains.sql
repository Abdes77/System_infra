-- Custom domains (step S097, SPEC R61): the two narrow functions the client role gets for them.
-- Same rules as 0003: SECURITY DEFINER, fixed search_path, `raise exception '<CODE>'`, granted
-- by name to erp_client and erp_admin. They trust the caller with the tenant id; the app checks
-- the DNS record with the hosting adapter before it calls domain_activate.

-- Pending domains per tenant; a tenant that asks for more is refused (TOO_MANY_DOMAINS).
create function platform_api.domain_request(p_tenant_id uuid, p_hostname text)
returns table (hostname text, kind text, status text, verified_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
declare
  v_app_domain text;
begin
  -- The app domain is the part of the tenant's own subdomain address after `<subdomain>.`.
  select substr(d.hostname, length(t.subdomain) + 2)
    into v_app_domain
    from platform.tenants t
    join platform.tenant_domains d on d.tenant_id = t.id and d.kind = 'subdomain'
   where t.id = p_tenant_id and t.status = 'active'
   order by d.hostname
   limit 1;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if p_hostname is null
     or length(p_hostname) > 253
     or p_hostname !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' then
    raise exception 'INVALID_HOSTNAME';
  end if;
  if p_hostname = v_app_domain or p_hostname like '%.' || v_app_domain then
    raise exception 'RESERVED_HOSTNAME';
  end if;
  if exists (select 1 from platform.tenant_domains d where d.hostname = p_hostname) then
    raise exception 'HOSTNAME_TAKEN';
  end if;
  if (select count(*) from platform.tenant_domains d
       where d.tenant_id = p_tenant_id and d.kind = 'custom') >= 10 then
    raise exception 'TOO_MANY_DOMAINS';
  end if;
  return query
    insert into platform.tenant_domains as d (hostname, tenant_id, kind, status, verified_at)
    values (p_hostname, p_tenant_id, 'custom', 'pending', null)
    returning d.hostname, d.kind, d.status, d.verified_at;
end
$fn$;

-- Activates the tenant's pending custom domain `p_hostname` (the app has verified its DNS), or,
-- with `p_remove`, deletes the tenant's custom domain. A hostname of another tenant, a
-- `subdomain` row and an unknown name change nothing; a null hostname changes nothing at all.
-- It always returns the tenant's custom domains as they are afterwards, oldest name first,
-- so `domain_activate(tenant, null)` is how the app lists them.
create function platform_api.domain_activate(
  p_tenant_id uuid, p_hostname text, p_remove boolean default false
)
returns table (hostname text, kind text, status text, verified_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  if p_hostname is not null then
    if coalesce(p_remove, false) then
      delete from platform.tenant_domains d
       where d.hostname = p_hostname and d.tenant_id = p_tenant_id and d.kind = 'custom';
    else
      update platform.tenant_domains d
         set status = 'active', verified_at = now()
       where d.hostname = p_hostname and d.tenant_id = p_tenant_id
         and d.kind = 'custom' and d.status = 'pending';
    end if;
  end if;
  return query
    select d.hostname, d.kind, d.status, d.verified_at
      from platform.tenant_domains d
     where d.tenant_id = p_tenant_id and d.kind = 'custom'
     order by d.hostname;
end
$fn$;

grant execute on function platform_api.domain_request(uuid, text) to erp_client, erp_admin;
grant execute on function platform_api.domain_activate(uuid, text, boolean) to erp_client, erp_admin;
