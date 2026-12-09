-- Custom-domain safety (docs/design/part-01.md 2.7 and 3.1, item 1.10, decision 015). A pending
-- custom domain expires 7 days after it was requested; an active one is checked again when its
-- last check is 60 minutes old, and is deactivated after 48 hours of unbroken failure. The rules
-- themselves are code (packages/server/src/domain-rules.ts); the job that applies them is
-- T01AS21. Here: the three clocks on the row, and four narrow functions.
--
-- Every function trusts the caller with the tenant id (tenancy.md §3) and reaches only the rows
-- of `platform.tenant_domains` with that tenant and kind `custom`, so a call with tenant A's id
-- and tenant B's hostname finds no row and changes nothing: expiry or deactivation can never free
-- a name another tenant holds or is verifying. `pg_temp` comes last in every search_path, so no
-- temporary object of the caller can shadow a name (see 0120). Nothing here builds SQL from input.

-- Constant or stable defaults: no table rewrite. Rows that exist count as requested now.
alter table platform.tenant_domains
  add column requested_at timestamptz not null default now(),
  add column checked_at timestamptz,
  add column failing_since timestamptz;

-- The outcome of one check of the tenant's custom domain `p_hostname`: `checked_at = now()`; on
-- success `failing_since` is cleared, on failure it is set when it is null (the 48-hour clock
-- starts once and is not moved by later failures). Returns `failing_since` afterwards.
-- `DOMAIN_NOT_FOUND` when the tenant has no such custom domain (so a caller never reads "no
-- failure" from a row that is gone). An error of the hosting adapter is not a check: the caller
-- does not call this function then.
create function platform_api.domain_check_record(
  p_tenant_id uuid, p_hostname text, p_ok boolean
)
returns timestamptz
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_failing timestamptz;
begin
  if p_ok is null then -- no outcome: nothing to record
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  update platform.tenant_domains d
     set checked_at = now(),
         failing_since = case when p_ok then null else coalesce(d.failing_since, now()) end
   where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.kind = 'custom'
  returning d.failing_since into v_failing;
  if not found then
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  return v_failing;
end
$fn$;

-- Ends the tenant's custom domain `p_hostname`: deletes its row (kind `custom`, that tenant) and
-- every session of that tenant created on that hostname (`auth.session.host`, stored normalised
-- by the server). Sessions of another tenant with the same host, and the tenant's sessions on any
-- other host (its own subdomain), stay. Returns the number of sessions ended. Deactivation by the
-- job, expiry and removal by the tenant all come here. `DOMAIN_NOT_FOUND` otherwise; then nothing
-- is deleted at all.
create function platform_api.domain_deactivate(p_tenant_id uuid, p_hostname text)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_ended integer;
begin
  delete from platform.tenant_domains d
   where d.tenant_id = p_tenant_id and d.hostname = p_hostname and d.kind = 'custom';
  if not found then
    raise exception 'DOMAIN_NOT_FOUND';
  end if;
  delete from auth.session s
   where s.tenant_id = p_tenant_id and s.host = p_hostname;
  get diagnostics v_ended = row_count;
  return v_ended;
end
$fn$;

-- The tenant's custom domains the job has something to do with: every pending one (it may have
-- expired), and every active one whose last check is 60 minutes old or more (or that was never
-- checked), or whose failure is 48 hours old or more. Oldest name first.
create function platform_api.domain_due(p_tenant_id uuid)
returns table (
  hostname text, status text, requested_at timestamptz, checked_at timestamptz,
  failing_since timestamptz
)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select d.hostname, d.status, d.requested_at, d.checked_at, d.failing_since
    from platform.tenant_domains d
   where d.tenant_id = p_tenant_id and d.kind = 'custom'
     and (d.status = 'pending'
          or (d.status = 'active'
              and (d.checked_at is null
                   or d.checked_at <= now() - interval '60 minutes'
                   or d.failing_since <= now() - interval '48 hours')))
   order by d.requested_at, d.hostname
$fn$;

-- Every custom domain of the tenant with its clocks, for the domains page (T01AS13): the result
-- type of `domain_activate` cannot grow additively and `domain_due` returns due rows only.
-- Oldest name first (by `requested_at`, then name).
create function platform_api.domain_list(p_tenant_id uuid)
returns table (
  hostname text, status text, verified_at timestamptz, requested_at timestamptz,
  checked_at timestamptz, failing_since timestamptz
)
language sql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select d.hostname, d.status, d.verified_at, d.requested_at, d.checked_at, d.failing_since
    from platform.tenant_domains d
   where d.tenant_id = p_tenant_id and d.kind = 'custom'
   order by d.requested_at, d.hostname
$fn$;

grant execute on function platform_api.domain_check_record(uuid, text, boolean)
  to erp_client, erp_admin;
grant execute on function platform_api.domain_deactivate(uuid, text) to erp_client, erp_admin;
grant execute on function platform_api.domain_due(uuid) to erp_client, erp_admin;
grant execute on function platform_api.domain_list(uuid) to erp_client, erp_admin;
