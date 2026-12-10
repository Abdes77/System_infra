-- Harden pass of the client role's function surface (review of T01AS23, docs/THREAT_MODEL.md row
-- CF-1): the hostname rule of `platform_api.domain_request` no longer depends on a setting of the
-- caller's session.
--
-- Before. The rule was the pattern '^(…\.)+…$', a string with a backslash. PL/pgSQL reads the
-- strings of a function body when the function runs, with the caller's
-- `standard_conforming_strings`. SQL run as erp_client could `set standard_conforming_strings =
-- off` first: the backslash was then an escape, `\.` became `.` (any character), and the function
-- stored a "hostname" such as `x?team=y/z w` for any tenant.
--
-- Now. The dot is written `[.]`, which reads the same under either setting. Nothing else of the
-- function changes (0007, with the search_path of 0121); create or replace keeps owner and grants.
-- No function of `platform_api` that erp_client may execute relies on a backslash any more, except
-- `usage_add`, whose day pattern '^\d{4}-\d{2}-\d{2}$' matches no day at all under the other
-- setting (it refuses, it never admits); packages/server/test/isolation/client-functions.test.ts
-- pins that list.

create or replace function platform_api.domain_request(p_tenant_id uuid, p_hostname text)
returns table (hostname text, kind text, status text, verified_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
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
     or p_hostname !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' then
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
