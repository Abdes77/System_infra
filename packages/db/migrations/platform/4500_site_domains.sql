-- The names of the tenants' websites (docs/design/part-45.md section 4; autobuild/SPEC.md Q45.101;
-- step TWS1S01). A website name is kept apart from the workspace names of `platform.tenant_domains`
-- and the portal names of `platform.portal_domains` (2002): one hostname is a workspace, a portal or
-- a website, never two of them, also when requests for it run at the same time.
--
-- erp_client holds no privilege on the table and reaches it only through the functions below
-- (docs/HOWTO.md, "How to add a definer function": `pg_temp` last in every search_path, every type
-- schema-qualified, no backslash, granted by name, never overloaded); erp_admin gets the table verbs
-- through the default privileges of 0001 (tenant export and deletion read and delete the tenant's
-- rows). Every function trusts the caller with the tenant id and the site id (tenancy.md §3) and
-- reaches only the rows of that tenant, so a call with tenant A's id and tenant B's hostname finds no
-- row and changes nothing. Nothing here builds SQL from input.
--
-- The four functions that make a hostname (`domain_request`, `portal_domain_request`,
-- `provision_tenant`, all re-created below, and `site_domain_request`) take the same
-- transaction-scoped advisory lock on the hostname before they read a domain table, so of two calls
-- for one name the second waits for the first to end and then finds the name taken.

create table platform.site_domains (
  hostname text primary key,
  tenant_id uuid not null references platform.tenants (id),
  -- The site in `tenant.sites` of the tenant's database; no foreign key reaches there.
  site_id uuid not null,
  kind text not null,
  status text not null,
  requested_at timestamptz not null default now(),
  verified_at timestamptz,
  checked_at timestamptz,
  failing_since timestamptz,
  constraint site_domains_hostname_check check (hostname = lower(hostname)),
  constraint site_domains_kind_check check (kind in ('subdomain', 'custom')),
  constraint site_domains_status_check check (status in ('pending', 'active'))
);
create index site_domains_tenant_idx on platform.site_domains (tenant_id);
-- One free address for each site. The tenant is part of the key, so a site id sent by one tenant can
-- never stand in the way of another tenant's site.
create unique index site_domains_subdomain_key on platform.site_domains (tenant_id, site_id)
  where kind = 'subdomain';

-- Every name of the tenant's sites, oldest first. An unknown tenant: no row.
create function platform_api.site_domain_list(p_tenant_id pg_catalog.uuid)
returns table (
  hostname pg_catalog.text, site_id pg_catalog.uuid, kind pg_catalog.text, status pg_catalog.text,
  requested_at pg_catalog.timestamptz, verified_at pg_catalog.timestamptz,
  checked_at pg_catalog.timestamptz, failing_since pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select d.hostname, d.site_id, d.kind, d.status, d.requested_at, d.verified_at, d.checked_at,
         d.failing_since
    from platform.site_domains d
   where d.tenant_id = p_tenant_id
   order by d.requested_at, d.hostname
$fn$;

-- Adds a name to the tenant's site and lists every website name of the tenant afterwards, oldest
-- first. In order: the lock on the hostname; the tenant's row, locked `for no key update` until the
-- transaction ends so the requests of one tenant count one after the other (`TENANT_NOT_FOUND` for an
-- unknown or closed tenant); `INVALID_HOSTNAME` (the checks of `domain_request`; null too);
-- `HOSTNAME_TAKEN` when any of the three tables holds the name (any kind, any tenant);
-- `RESERVED_HOSTNAME`; `TOO_MANY_DOMAINS`. The last two by kind:
--   custom: `pending`; reserved is a name at or under the parent domain (the name after its first
--     label) of any tenant's workspace address, as for a portal name; at most 3 for one site.
--   subdomain (the free address under the platform's own domain for websites, which the caller
--     names): `active` at once; reserved is a first label `platform.subdomain_reserved` refuses; one
--     for each site. The parent rule is not asked: on a local stack that domain lies under the
--     workspaces' own parent (`sites.localhost`).
-- Any other kind, or no site id, is a mistake of the caller: the table's own checks refuse the row.
create function platform_api.site_domain_request(
  p_tenant_id pg_catalog.uuid, p_site_id pg_catalog.uuid, p_hostname pg_catalog.text,
  p_kind pg_catalog.text
)
returns table (
  hostname pg_catalog.text, site_id pg_catalog.uuid, kind pg_catalog.text, status pg_catalog.text,
  requested_at pg_catalog.timestamptz, verified_at pg_catalog.timestamptz,
  checked_at pg_catalog.timestamptz, failing_since pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_hostname is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('platform.hostname:' || p_hostname, 0)
    );
  end if;
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if p_hostname is null
     or length(p_hostname) > 253
     or p_hostname !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' then
    raise exception 'INVALID_HOSTNAME';
  end if;
  if exists (select 1 from platform.site_domains d where d.hostname = p_hostname)
     or exists (select 1 from platform.tenant_domains d where d.hostname = p_hostname)
     or exists (select 1 from platform.portal_domains d where d.hostname = p_hostname) then
    raise exception 'HOSTNAME_TAKEN';
  end if;
  if p_kind = 'subdomain' then
    if platform.subdomain_reserved(split_part(p_hostname, '.', 1)) then
      raise exception 'RESERVED_HOSTNAME';
    end if;
    if exists (select 1 from platform.site_domains d
                where d.tenant_id = p_tenant_id and d.site_id = p_site_id
                  and d.kind = 'subdomain') then
      raise exception 'TOO_MANY_DOMAINS';
    end if;
  else
    if exists (
      select 1
        from (select distinct substr(d.hostname, strpos(d.hostname, '.') + 1) as parent
                from platform.tenant_domains d
               where d.kind = 'subdomain' and strpos(d.hostname, '.') > 0) s
       where p_hostname = s.parent
          or right(p_hostname, length(s.parent) + 1) = '.' || s.parent
    ) then
      raise exception 'RESERVED_HOSTNAME';
    end if;
    if (select count(*) from platform.site_domains d
         where d.tenant_id = p_tenant_id and d.site_id = p_site_id and d.kind = 'custom') >= 3 then
      raise exception 'TOO_MANY_DOMAINS';
    end if;
  end if;
  insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
  values (p_hostname, p_tenant_id, p_site_id, p_kind,
          case when p_kind = 'subdomain' then 'active' else 'pending' end,
          case when p_kind = 'subdomain' then now() end);
  return query
    select d.hostname, d.site_id, d.kind, d.status, d.requested_at, d.verified_at, d.checked_at,
           d.failing_since
      from platform.site_domains d
     where d.tenant_id = p_tenant_id
     order by d.requested_at, d.hostname;
end
$fn$;

-- Activates the tenant's pending website name (the caller has verified its DNS record):
-- `verified_at = now()`; an active one stays as it is. Lists the tenant's website names afterwards,
-- oldest first. `DOMAIN_NOT_FOUND` when the tenant has no such website name.
create function platform_api.site_domain_activate(
  p_tenant_id pg_catalog.uuid, p_hostname pg_catalog.text
)
returns table (
  hostname pg_catalog.text, site_id pg_catalog.uuid, kind pg_catalog.text, status pg_catalog.text,
  requested_at pg_catalog.timestamptz, verified_at pg_catalog.timestamptz,
  checked_at pg_catalog.timestamptz, failing_since pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform 1 from platform.site_domains d
    where d.tenant_id = p_tenant_id and d.hostname = p_hostname
      for update;
  if not found then
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  update platform.site_domains d
     set status = 'active', verified_at = now()
   where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.status = 'pending';
  return query
    select d.hostname, d.site_id, d.kind, d.status, d.requested_at, d.verified_at, d.checked_at,
           d.failing_since
      from platform.site_domains d
     where d.tenant_id = p_tenant_id
     order by d.requested_at, d.hostname;
end
$fn$;

-- The outcome of one check of the tenant's website name, as `portal_domain_check_record` (2002):
-- `checked_at = now()`; a success clears `failing_since`, a failure sets it when it is null.
-- Returns `failing_since` afterwards. `DOMAIN_NOT_FOUND` when the tenant has no such website name,
-- and for a null outcome.
create function platform_api.site_domain_check_record(
  p_tenant_id pg_catalog.uuid, p_hostname pg_catalog.text, p_ok pg_catalog.bool
)
returns pg_catalog.timestamptz
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_failing pg_catalog.timestamptz;
begin
  if p_ok is null then -- no outcome: nothing to record
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  update platform.site_domains d
     set checked_at = now(),
         failing_since = case when p_ok then null else coalesce(d.failing_since, now()) end
   where d.tenant_id = p_tenant_id and d.hostname = p_hostname
  returning d.failing_since into v_failing;
  if not found then
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  return v_failing;
end
$fn$;

-- Ends the tenant's website name: deletes its row. `DOMAIN_NOT_FOUND` when the tenant has no such
-- website name; then nothing is deleted.
create function platform_api.site_domain_deactivate(
  p_tenant_id pg_catalog.uuid, p_hostname pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  delete from platform.site_domains d
   where d.tenant_id = p_tenant_id and d.hostname = p_hostname;
  if not found then
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
end
$fn$;

-- The tenant's own names of websites the periodic check has something to do with, as
-- `portal_domain_due` (2002): every pending one, and every active one whose last check is 60 minutes
-- old or more (or that was never checked), or whose failure is 48 hours old or more. Oldest first. A
-- subdomain is the platform's own and is never checked.
create function platform_api.site_domain_due(p_tenant_id pg_catalog.uuid)
returns table (
  hostname pg_catalog.text, status pg_catalog.text, requested_at pg_catalog.timestamptz,
  checked_at pg_catalog.timestamptz, failing_since pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select d.hostname, d.status, d.requested_at, d.checked_at, d.failing_since
    from platform.site_domains d
   where d.tenant_id = p_tenant_id
     and d.kind = 'custom'
     and (d.status = 'pending'
          or (d.status = 'active'
              and (d.checked_at is null
                   or d.checked_at <= now() - '60 minutes'::pg_catalog.interval
                   or d.failing_since <= now() - '48 hours'::pg_catalog.interval)))
   order by d.requested_at, d.hostname
$fn$;

-- The site of an active name, with the tenant's status (`active`, or `closed` for a closed tenant, as
-- `resolve_host` answers it), the kind of the name asked, the site's main address (its active custom
-- name verified first, else the name asked) and its free address (its active subdomain, else null). A
-- pending or unknown name: no row.
create function platform_api.site_host(p_hostname pg_catalog.text)
returns table (
  tenant_id pg_catalog.uuid, site_id pg_catalog.uuid, tenant_status pg_catalog.text,
  kind pg_catalog.text, main_hostname pg_catalog.text, free_hostname pg_catalog.text
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select d.tenant_id, d.site_id, t.status, d.kind,
         coalesce(
           (select c.hostname
              from platform.site_domains c
             where c.tenant_id = d.tenant_id and c.site_id = d.site_id
               and c.kind = 'custom' and c.status = 'active'
             order by c.verified_at, c.requested_at, c.hostname
             limit 1),
           d.hostname),
         (select f.hostname
            from platform.site_domains f
           where f.tenant_id = d.tenant_id and f.site_id = d.site_id
             and f.kind = 'subdomain' and f.status = 'active')
    from platform.site_domains d
    join platform.tenants t on t.id = d.tenant_id
   where d.hostname = p_hostname and d.status = 'active'
     and t.status in ('active', 'closed')
$fn$;

-- `domain_request` with its signature, result and the body of 2002, plus one check: a hostname of
-- `platform.site_domains` is taken.
create or replace function platform_api.domain_request(
  p_tenant_id pg_catalog.uuid, p_hostname pg_catalog.text
)
returns table (
  hostname pg_catalog.text, kind pg_catalog.text, status pg_catalog.text,
  verified_at pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_app_domain pg_catalog.text;
begin
  if p_hostname is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('platform.hostname:' || p_hostname, 0)
    );
  end if;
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
  if exists (select 1 from platform.tenant_domains d where d.hostname = p_hostname)
     or exists (select 1 from platform.portal_domains d where d.hostname = p_hostname)
     or exists (select 1 from platform.site_domains d where d.hostname = p_hostname) then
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

-- `portal_domain_request` with its signature, result and the body of 2002, plus the same check.
create or replace function platform_api.portal_domain_request(
  p_tenant_id pg_catalog.uuid, p_hostname pg_catalog.text
)
returns table (
  hostname pg_catalog.text, status pg_catalog.text, requested_at pg_catalog.timestamptz,
  verified_at pg_catalog.timestamptz, checked_at pg_catalog.timestamptz,
  failing_since pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_hostname is not null then
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('platform.hostname:' || p_hostname, 0)
    );
  end if;
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  if p_hostname is not null then
    if length(p_hostname) > 253
       or p_hostname !~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$' then
      raise exception 'INVALID_HOSTNAME';
    end if;
    if exists (select 1 from platform.portal_domains d where d.hostname = p_hostname)
       or exists (select 1 from platform.tenant_domains d where d.hostname = p_hostname)
       or exists (select 1 from platform.site_domains d where d.hostname = p_hostname) then
      raise exception 'HOSTNAME_TAKEN';
    end if;
    if exists (
      select 1
        from (select distinct substr(d.hostname, strpos(d.hostname, '.') + 1) as parent
                from platform.tenant_domains d
               where d.kind = 'subdomain' and strpos(d.hostname, '.') > 0) s
       where p_hostname = s.parent
          or right(p_hostname, length(s.parent) + 1) = '.' || s.parent
    ) then
      raise exception 'RESERVED_HOSTNAME';
    end if;
    if (select count(*) from platform.portal_domains d where d.tenant_id = p_tenant_id) >= 5 then
      raise exception 'TOO_MANY_DOMAINS';
    end if;
    insert into platform.portal_domains (hostname, tenant_id, status)
    values (p_hostname, p_tenant_id, 'pending');
  end if;
  return query
    select d.hostname, d.status, d.requested_at, d.verified_at, d.checked_at, d.failing_since
      from platform.portal_domains d
     where d.tenant_id = p_tenant_id
     order by d.requested_at, d.hostname;
end
$fn$;

-- `provision_tenant` with its signature, result and the body of 2004, plus the same check, answered
-- `SUBDOMAIN_TAKEN` as for a portal name.
create or replace function platform_api.provision_tenant(
  p_signup_id pg_catalog.uuid,
  p_tenant_id pg_catalog.uuid,
  p_owner_user_id pg_catalog.uuid,
  p_hostname pg_catalog.text
) returns pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $$
declare
  v_signup platform.signups;
  v_region pg_catalog.text;
  v_constraint pg_catalog.text;
  v_card_offer pg_catalog.uuid;
  v_trial_offer pg_catalog.uuid;
  v_trial_days pg_catalog.int4;
  v_email_hash pg_catalog.text;
begin
  select * into v_signup from platform.signups s where s.id = p_signup_id for update;
  if not found then
    raise exception 'SIGNUP_NOT_FOUND';
  end if;
  if v_signup.status = 'provisioned' then
    return v_signup.tenant_id;
  end if;
  if v_signup.status not in ('paid', 'trial') then
    raise exception 'SIGNUP_NOT_PAID';
  end if;
  if v_signup.status = 'trial' then
    -- A trial without card: its offer is the card-less one `signup_mark_trial` counted.
    select o.id, o.days into v_trial_offer, v_trial_days
      from platform.trial_offers o
     where o.id = v_signup.trial_offer_id and not o.card_required;
    if v_trial_offer is null then
      raise exception 'SIGNUP_NOT_PAID';
    end if;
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
  -- The lock of `domain_request`, `portal_domain_request` and `site_domain_request` on the
  -- hostname, then the portal and the website names: a hostname is a workspace, a portal or a
  -- website, never two of them (2003, 4500).
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.hostname:' || p_hostname, 0)
  );
  if exists (select 1 from platform.portal_domains d where d.hostname = p_hostname)
     or exists (select 1 from platform.site_domains d where d.hostname = p_hostname) then
    raise exception 'SUBDOMAIN_TAKEN';
  end if;

  -- Only an offer that needs a card is a trial of a paid signup (Stripe's trial period); a
  -- card-less offer on a paid signup is a refused trial that went on as a paid one.
  if v_signup.status = 'paid' then
    select o.id into v_card_offer
      from platform.trial_offers o
     where o.id = v_signup.trial_offer_id and o.card_required
       for update;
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
  v_email_hash := encode(sha256(convert_to(lower(v_signup.email), 'UTF8')), 'hex');
  if v_trial_offer is not null then
    insert into platform.tenant_billing
      (tenant_id, billing_user_id, trial_offer_id, trial_ends_at, updated_at)
    values (p_tenant_id, p_owner_user_id, v_trial_offer,
            now() + pg_catalog.make_interval(days => v_trial_days), now());
    -- The signup's card-less use: the newest of its offer and address without a tenant.
    update platform.trial_uses u set tenant_id = p_tenant_id
     where u.id = (select n.id from platform.trial_uses n
                    where n.offer_id = v_trial_offer
                      and n.email_hash = v_email_hash
                      and not n.card_required
                      and n.tenant_id is null
                    order by n.created_at desc, n.id desc
                    limit 1);
  else
    insert into platform.tenant_billing (tenant_id, billing_user_id, trial_offer_id, updated_at)
    values (p_tenant_id, p_owner_user_id, v_card_offer, now());
  end if;
  if v_card_offer is not null then
    insert into platform.trial_uses (id, offer_id, email_hash, ip_hash, card_required, tenant_id)
    values (gen_random_uuid(), v_card_offer, v_email_hash, null, true, p_tenant_id);
    update platform.trial_offers o set uses = o.uses + 1 where o.id = v_card_offer;
  end if;
  update platform.signups s set status = 'provisioned', tenant_id = p_tenant_id
   where s.id = p_signup_id;
  update platform.funnel_events f set tenant_id = p_tenant_id
   where f.signup_id = p_signup_id and f.tenant_id is null;
  return p_tenant_id;
end;
$$;

revoke all on function platform_api.site_domain_list(pg_catalog.uuid) from public;
revoke all on function platform_api.site_domain_request(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.site_domain_activate(pg_catalog.uuid, pg_catalog.text)
  from public;
revoke all on function platform_api.site_domain_check_record(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.bool
) from public;
revoke all on function platform_api.site_domain_deactivate(pg_catalog.uuid, pg_catalog.text)
  from public;
revoke all on function platform_api.site_domain_due(pg_catalog.uuid) from public;
revoke all on function platform_api.site_host(pg_catalog.text) from public;
revoke all on function platform_api.domain_request(pg_catalog.uuid, pg_catalog.text) from public;
revoke all on function platform_api.portal_domain_request(pg_catalog.uuid, pg_catalog.text)
  from public;
revoke all on function platform_api.provision_tenant(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text
) from public;

grant execute on function platform_api.site_domain_list(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.site_domain_request(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.site_domain_activate(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.site_domain_check_record(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.bool
) to erp_client, erp_admin;
grant execute on function platform_api.site_domain_deactivate(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.site_domain_due(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.site_host(pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.domain_request(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.portal_domain_request(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.provision_tenant(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text
) to erp_client, erp_admin;
