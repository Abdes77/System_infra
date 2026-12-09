-- Repair of 0910 (step T09CS13, the review of T09CS06): `platform_api.email_tenant_info` also
-- answers `resumed_at`, when staff last resumed the tenant's external mail. The rate check of
-- design 2.31 counts the messages of the last 7 days; without the time of the resume it counted
-- the messages that caused the pause again, so the first bounce after a staff resume paused the
-- tenant once more. The check now counts only the messages created after the resume. The
-- function gains one output column, which `create or replace` cannot do, so it is dropped and
-- created again in this one transaction with its owner, settings and grants as in 0910.
drop function platform_api.email_tenant_info(uuid);

create function platform_api.email_tenant_info(p_tenant_id uuid)
returns table (
  name text, subdomain text, paused_at timestamptz, paused_reason text, resumed_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform
as $fn$
begin
  return query
    select t.name, t.subdomain, s.paused_at, s.paused_reason, s.resumed_at
      from platform.tenants t
      left join platform.email_tenant_state s on s.tenant_id = t.id
     where t.id = p_tenant_id;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
end
$fn$;

grant execute on function platform_api.email_tenant_info(uuid) to erp_client, erp_admin;
