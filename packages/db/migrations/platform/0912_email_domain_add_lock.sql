-- Repair of 0910 (review of step T09CS01): `platform_api.email_domain_add` counted the tenant's
-- domains without a lock, so two adds of one tenant that ran at the same time both passed the
-- limit of 5 and the tenant held more (each domain is also registered with the email provider,
-- whose number of domains the whole platform shares). The function now locks the tenant's row
-- until its transaction ends, so the adds of one tenant run one after the other and each counts
-- what the one before it committed. `for no key update` lets the foreign key checks of other
-- inserts for the tenant (`email_send_note`) pass meanwhile. Everything else is as in 0910;
-- owner, grants and the signature stay (`create or replace`).
create or replace function platform_api.email_domain_add(
  p_tenant_id uuid, p_domain text, p_provider text
)
returns setof platform.email_domains
language plpgsql
security definer
set search_path = pg_catalog, platform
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
     or p_domain !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' then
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
