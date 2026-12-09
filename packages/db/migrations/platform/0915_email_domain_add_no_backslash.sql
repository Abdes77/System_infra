-- Repair of 0914 after the merge of track TSEC1 (rule 10 of autobuild/CHAIN.md: checks grow).
-- TSEC1's catalog test (packages/db/test/security/definer-functions.test.ts, rule 2e) refuses a
-- backslash in the body of a definer function: `platform_api.email_domain_add` checked the domain
-- with `\.`. The pattern is the same with `[.]` (docs/HOWTO.md, "How to add a definer
-- function"); signature, body, rules, owner and grants are those of 0914, unchanged otherwise.
-- `create or replace` keeps the function's identity; the grant is restated by name.

create or replace function platform_api.email_domain_add(
  p_tenant_id pg_catalog.uuid, p_domain pg_catalog.text, p_provider pg_catalog.text
)
returns setof platform.email_domains
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if p_domain is null
     or length(p_domain) > 253
     or p_domain !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' then
    raise exception 'INVALID_DOMAIN';
  end if;
  if exists (select 1 from platform.email_domains d where d.domain = p_domain) then
    raise exception 'DOMAIN_TAKEN';
  end if;
  if (select count(*) from platform.email_domains d where d.tenant_id = p_tenant_id) >= 5 then
    raise exception 'TOO_MANY_DOMAINS';
  end if;
  return query
    insert into platform.email_domains as d (domain, tenant_id, provider)
    values (p_domain, p_tenant_id, p_provider)
    returning d.*;
end
$fn$;

grant execute on function platform_api.email_domain_add(pg_catalog.uuid, pg_catalog.text, pg_catalog.text)
  to erp_client, erp_admin;
