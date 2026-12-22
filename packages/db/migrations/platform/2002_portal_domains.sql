-- A tenant's own portal names (docs/design/part-20.md 2.3, 2.23, 3.3 and 5.4; autobuild/SPEC.md
-- Q20.51, Q20.57; step T20ES01). A portal name is kept apart from the workspace names of
-- `platform.tenant_domains`: one hostname is a workspace or a portal, never both, also when two
-- requests for it run at the same time.
--
-- erp_client holds no privilege on the table and reaches it only through the six functions below
-- (docs/HOWTO.md, "How to add a definer function": `pg_temp` last in every search_path, every
-- type schema-qualified, no backslash, granted by name, never overloaded); erp_admin gets the
-- table verbs through the default privileges of 0001 (tenant export and deletion read and delete
-- the tenant's rows). Every function trusts the caller with the tenant id (tenancy.md §3) and
-- reaches only the rows of that tenant, so a call with tenant A's id and tenant B's hostname finds
-- no row and changes nothing. Nothing here builds SQL from input.
--
-- Both `domain_request` (re-created below) and `portal_domain_request` take the same
-- transaction-scoped advisory lock on the hostname before they read either table, so of two
-- requests for one name, the second waits for the first to end and then finds the name taken.

create table platform.portal_domains (
  hostname text primary key,
  tenant_id uuid not null references platform.tenants (id),
  status text not null,
  requested_at timestamptz not null default now(),
  verified_at timestamptz,
  checked_at timestamptz,
  failing_since timestamptz,
  constraint portal_domains_hostname_check check (hostname = lower(hostname)),
  constraint portal_domains_status_check check (status in ('pending', 'active'))
);
create index portal_domains_tenant_idx on platform.portal_domains (tenant_id);

-- The tenant of an active portal name, as `resolve_host` answers a workspace name: an active
-- tenant, or a closed one with `status = 'closed'` (the only two states of `platform.tenants`).
-- A pending or unknown name: no row.
create function platform_api.portal_domain_resolve(p_hostname pg_catalog.text)
returns table (
  tenant_id pg_catalog.uuid, status pg_catalog.text, database_id pg_catalog.text,
  region pg_catalog.text, name pg_catalog.text, branding pg_catalog.jsonb
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select t.id, t.status, t.database_id, t.region, t.name, t.branding
    from platform.portal_domains d
    join platform.tenants t on t.id = d.tenant_id
   where d.hostname = p_hostname and d.status = 'active'
     and t.status in ('active', 'closed')
$fn$;

-- Adds a pending portal name to the tenant and lists the tenant's portal names afterwards, oldest
-- first; a null hostname only lists. In order: the lock on the hostname; the tenant's row, locked
-- `for no key update` until the transaction ends so the requests of one tenant count one after the
-- other (`TENANT_NOT_FOUND` for an unknown or closed tenant); `INVALID_HOSTNAME` (the checks of
-- `domain_request`); `HOSTNAME_TAKEN` when either table holds the name (any kind, any tenant);
-- `RESERVED_HOSTNAME` for a name at or under the parent domain (the name after its first label)
-- of any tenant's subdomain row; `TOO_MANY_DOMAINS` at 5 portal names.
create function platform_api.portal_domain_request(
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
       or exists (select 1 from platform.tenant_domains d where d.hostname = p_hostname) then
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

-- Activates the tenant's pending portal name (the caller has verified its DNS record):
-- `verified_at = now()`; an active one stays as it is. Lists the tenant's portal names
-- afterwards, oldest first. `DOMAIN_NOT_FOUND` when the tenant has no such portal name.
create function platform_api.portal_domain_activate(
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
  perform 1 from platform.portal_domains d
    where d.tenant_id = p_tenant_id and d.hostname = p_hostname
      for update;
  if not found then
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  update platform.portal_domains d
     set status = 'active', verified_at = now()
   where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.status = 'pending';
  return query
    select d.hostname, d.status, d.requested_at, d.verified_at, d.checked_at, d.failing_since
      from platform.portal_domains d
     where d.tenant_id = p_tenant_id
     order by d.requested_at, d.hostname;
end
$fn$;

-- The outcome of one check of the tenant's portal name, as `domain_check_record` (0104):
-- `checked_at = now()`; a success clears `failing_since`, a failure sets it when it is null.
-- Returns `failing_since` afterwards. `DOMAIN_NOT_FOUND` when the tenant has no such portal
-- name, and for a null outcome.
create function platform_api.portal_domain_check_record(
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
  update platform.portal_domains d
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

-- Ends the tenant's portal name: deletes its row. `DOMAIN_NOT_FOUND` when the tenant has no such
-- portal name; then nothing is deleted. Portal sessions are tenant rows: the procedure that calls
-- this deletes those of the host (design 3.3; no SQL names platform and tenant tables together).
create function platform_api.portal_domain_deactivate(
  p_tenant_id pg_catalog.uuid, p_hostname pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  delete from platform.portal_domains d
   where d.tenant_id = p_tenant_id and d.hostname = p_hostname;
  if not found then
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
end
$fn$;

-- The tenant's portal names the periodic check has something to do with, as `domain_due` (0104,
-- body of 0126): every pending one, and every active one whose last check is 60 minutes old or
-- more (or that was never checked), or whose failure is 48 hours old or more. Oldest first.
create function platform_api.portal_domain_due(p_tenant_id pg_catalog.uuid)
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
    from platform.portal_domains d
   where d.tenant_id = p_tenant_id
     and (d.status = 'pending'
          or (d.status = 'active'
              and (d.checked_at is null
                   or d.checked_at <= now() - '60 minutes'::pg_catalog.interval
                   or d.failing_since <= now() - '48 hours'::pg_catalog.interval)))
   order by d.requested_at, d.hostname
$fn$;

-- `domain_request` with its signature, result and the body of 0126 (the rule of track T01A:
-- re-created after 0126, `pg_temp` last, qualified types), plus the lock on the hostname taken
-- before either table is read, and one check: a hostname of `platform.portal_domains` is taken.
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
     or exists (select 1 from platform.portal_domains d where d.hostname = p_hostname) then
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

revoke all on function platform_api.portal_domain_resolve(pg_catalog.text) from public;
revoke all on function platform_api.portal_domain_request(pg_catalog.uuid, pg_catalog.text)
  from public;
revoke all on function platform_api.portal_domain_activate(pg_catalog.uuid, pg_catalog.text)
  from public;
revoke all on function platform_api.portal_domain_check_record(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.bool
) from public;
revoke all on function platform_api.portal_domain_deactivate(pg_catalog.uuid, pg_catalog.text)
  from public;
revoke all on function platform_api.portal_domain_due(pg_catalog.uuid) from public;
revoke all on function platform_api.domain_request(pg_catalog.uuid, pg_catalog.text) from public;

grant execute on function platform_api.portal_domain_resolve(pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.portal_domain_request(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.portal_domain_activate(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.portal_domain_check_record(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.bool
) to erp_client, erp_admin;
grant execute on function platform_api.portal_domain_deactivate(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.portal_domain_due(pg_catalog.uuid) to erp_client, erp_admin;
grant execute on function platform_api.domain_request(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;

-- The reserved name (design 2.23): `portal` is reserved as a subdomain. 0105 reserved it already;
-- the insert keeps it so whatever happened since. `RESERVED_SUBDOMAINS`
-- (packages/db/src/reserved-subdomains.ts) holds it too. The guard refuses a database where a
-- tenant already has the subdomain `portal` (none exists on a hosted database).
insert into platform.reserved_subdomains (name, reason) values ('portal', 'portal addresses')
on conflict do nothing;

do $guard$
begin
  if exists (select 1 from platform.tenants t where t.subdomain = 'portal') then
    raise exception 'a tenant has the subdomain portal, which is reserved for portal addresses';
  end if;
end
$guard$;
