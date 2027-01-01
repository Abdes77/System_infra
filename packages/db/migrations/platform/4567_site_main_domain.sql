-- The owner's own website on the main domain (autobuild/SPEC.md Q45.1209; docs/design/part-45.md
-- section 2, D1; step TWS12S04). Every surface refuses a name at or under the platform's own domain
-- before it asks the database, so no tenant can request it. This one function gives exactly that name
-- and the `www.` before it to one website of the owner's own company, and takes them back.
--
-- erp_admin alone may call it. It trusts no argument for who the owner is: that is the active tenant
-- whose overrides switch on the entitlement `staff`, read here from the platform's own rows. The rules
-- of a definer function are those at the top of 4500 (docs/HOWTO.md, "How to add a definer function").

-- With `p_on`, `p_domain` and `www.` before it become two `active` names of the tenant's own, verified
-- now: `site_host`, the gate and the hourly check treat them as any other. True when a row was written,
-- false when the website has both already. In order: the lock on each hostname that every function which
-- makes one takes (4500), in the order of the names; the tenant's row `for no key update`, which a
-- change of its overrides holds too, so whoever waited here reads what that change left; then
--   NOT_THE_OWNER        the tenant is not active, or its overrides do not switch on `staff`;
--   MORE_THAN_ONE_OWNER  another active tenant has `staff` as well, by its overrides or its plan: nobody
--                        can say which one the owner is;
--   SITE_NOT_FOUND       the tenant has no name of a website of this id;
--   INVALID_HOSTNAME     as for `site_domain_request`, for the name with `www.`;
--   HOSTNAME_TAKEN       a workspace, a portal or a website has one of the two, in any state; of this
--                        website itself when it is not such an active name.
-- The limit of three names for one website is not asked.
--
-- Without `p_on` the two rows of this website go, and nothing else, whatever became of the tenant's
-- right, so that the names can always be taken off. True when a row went. A null `p_on` does nothing.
create function platform_api.site_domain_give_main(
  p_tenant_id pg_catalog.uuid, p_site_id pg_catalog.uuid, p_domain pg_catalog.text,
  p_on pg_catalog.bool
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_www pg_catalog.text;
  v_status pg_catalog.text;
begin
  -- Built here, so that no caller can name a second one.
  v_www := 'www.' || p_domain;
  if p_domain is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(
        'platform.hostname:' || least(p_domain collate "C", v_www collate "C"), 0)
    );
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(
        'platform.hostname:' || greatest(p_domain collate "C", v_www collate "C"), 0)
    );
  end if;
  select t.status into v_status
    from platform.tenants t
   where t.id = p_tenant_id
     for no key update;

  if not p_on then
    delete from platform.site_domains d
     where d.tenant_id = p_tenant_id and d.site_id = p_site_id and d.hostname in (p_domain, v_www);
    return found;
  end if;
  if p_on is null then
    return false;
  end if;

  if v_status is distinct from 'active'
     or not exists (select 1 from platform.tenant_overrides o
                     where o.tenant_id = p_tenant_id
                       and o.features -> 'staff' = 'true'::pg_catalog.jsonb) then
    raise exception 'NOT_THE_OWNER';
  end if;
  if exists (
    select 1
      from platform.tenants t
      left join platform.tenant_overrides o on o.tenant_id = t.id
     where t.id <> p_tenant_id and t.status = 'active'
       and (o.features -> 'staff' = 'true'::pg_catalog.jsonb
            or (o.features -> 'staff' is distinct from 'false'::pg_catalog.jsonb
                and exists (select 1 from platform.plan_features f
                             where f.plan_key = t.plan_key and f.feature_key = 'staff')))
  ) then
    raise exception 'MORE_THAN_ONE_OWNER';
  end if;
  if not exists (select 1 from platform.site_domains d
                  where d.tenant_id = p_tenant_id and d.site_id = p_site_id) then
    raise exception 'SITE_NOT_FOUND';
  end if;
  if p_domain is null
     or length(v_www) > 253
     or p_domain !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' then
    raise exception 'INVALID_HOSTNAME';
  end if;
  if exists (select 1 from platform.site_domains d
              where d.hostname in (p_domain, v_www)
                and not (d.tenant_id = p_tenant_id and d.site_id = p_site_id
                         and d.kind = 'custom' and d.status = 'active'))
     or exists (select 1 from platform.tenant_domains d where d.hostname in (p_domain, v_www))
     or exists (select 1 from platform.portal_domains d where d.hostname in (p_domain, v_www)) then
    raise exception 'HOSTNAME_TAKEN';
  end if;
  -- What is left under these names is this website's own.
  insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
  select n.hostname, p_tenant_id, p_site_id, 'custom', 'active', now()
    from (select p_domain as hostname union all select v_www) n
   where not exists (select 1 from platform.site_domains d where d.hostname = n.hostname);
  return found;
end
$fn$;

revoke all on function platform_api.site_domain_give_main(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.bool
) from public;
grant execute on function platform_api.site_domain_give_main(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.bool
) to erp_admin;
