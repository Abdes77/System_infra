-- Payments (track TWS9, autobuild/SPEC.md Q45.901, Q45.902): which connected account belongs to
-- which tenant, and what it may do. `platform.payment_accounts` holds every account a tenant ever
-- had, at most one of them not `closed`. A closed one stays as it is: it never opens again, is
-- never bound to another tenant, and a late event or refund still finds its own tenant.
-- Built on the pattern of `platform.schedule_hook_routes` (migration 3722): erp_client holds no
-- privilege on the table and reaches it only through the four functions below
-- (docs/HOWTO.md, "How to add a definer function": pg_temp last, every type schema-qualified,
-- granted by name). erp_admin reads it and removes the rows of a tenant that is deleted; the other
-- verbs that the default privileges of 0001 give it are taken away, so no statement of an app can
-- write another tenant on an account. The functions trust the caller with the tenant id
-- (docs/contracts/tenancy.md §3).
--
-- Every time compared here is this database's own: the caller takes `asked_at` from
-- `payment_account_get`, asks the provider, and hands that time back to `payment_account_set`.
-- These times are whole milliseconds, because a caller's `Date` holds no more: with microseconds
-- a look begun just after a stored one would come back older than it.
create table platform.payment_accounts (
  account_id text primary key,
  tenant_id uuid not null references platform.tenants (id),
  provider text not null,
  state text not null,
  checked_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_accounts_provider_check check (provider in ('stripe')),
  constraint payment_accounts_account_id_check
    check (char_length(account_id) between 1 and 100 and account_id ~ '^[A-Za-z0-9_]+$'),
  constraint payment_accounts_state_check
    check (state in ('open', 'ready', 'limited', 'closed'))
);
create unique index payment_accounts_current_idx on platform.payment_accounts (tenant_id)
  where state <> 'closed';
create index payment_accounts_tenant_idx on platform.payment_accounts (tenant_id);

revoke insert, update, truncate on platform.payment_accounts from erp_admin;

-- The tenant's account that is not closed, else the one that was closed last, how many accounts it
-- ever had, and the time of this look (`asked_at`, for `payment_account_set`). No row for a tenant
-- that never had one.
create function platform_api.payment_account_get(p_tenant_id pg_catalog.uuid)
returns table (
  provider pg_catalog.text,
  account_id pg_catalog.text,
  state pg_catalog.text,
  checked_at pg_catalog.timestamptz,
  updated_at pg_catalog.timestamptz,
  accounts pg_catalog.int4,
  asked_at pg_catalog.timestamptz
)
language sql
volatile
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select a.provider, a.account_id, a.state, a.checked_at, a.updated_at,
         (select count(*)::pg_catalog.int4 from platform.payment_accounts o
           where o.tenant_id = a.tenant_id),
         date_trunc('milliseconds', clock_timestamp())
    from platform.payment_accounts a
   where a.tenant_id = p_tenant_id
   order by a.state = 'closed', a.updated_at desc, a.created_at desc, a.account_id desc
   limit 1
$fn$;

-- The tenant an account belongs to, closed or not, its state and when that was last stored (of a
-- closed one: when it was closed); no row for an unknown one. Nothing else.
create function platform_api.payment_account_find(p_account_id pg_catalog.text)
returns table (
  tenant_id pg_catalog.uuid,
  state pg_catalog.text,
  updated_at pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select a.tenant_id, a.state, a.updated_at
    from platform.payment_accounts a
   where a.account_id = p_account_id
$fn$;

-- Stores a new account of the tenant and answers the tenant's account that is not closed: this
-- one, in state `open`, or the one the tenant has already. In that case the new one is stored as
-- `closed`, so that it is known and counts; of two calls at once one account wins and both callers
-- see it. The open account given again changes nothing. An account that another tenant has, closed
-- or not, and a closed one of this tenant: `ACCOUNT_TAKEN`. An unknown or closed tenant:
-- `TENANT_NOT_FOUND`. The lock on the tenant row puts the calls for one tenant in a line and holds
-- off its deletion; two tenants claiming one account at once are settled by the primary key (the
-- second waits for the first, then finds its row).
create function platform_api.payment_account_put(
  p_tenant_id pg_catalog.uuid,
  p_provider pg_catalog.text,
  p_account_id pg_catalog.text
)
returns table (
  provider pg_catalog.text,
  account_id pg_catalog.text,
  state pg_catalog.text,
  checked_at pg_catalog.timestamptz,
  updated_at pg_catalog.timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_current pg_catalog.text;
  v_now pg_catalog.timestamptz;
begin
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  -- A row that is being closed right now is waited for, and then is not the current one any more.
  select a.account_id into v_current from platform.payment_accounts a
    where a.tenant_id = p_tenant_id and a.state <> 'closed'
      for no key update;
  v_now := clock_timestamp();
  insert into platform.payment_accounts
    (account_id, tenant_id, provider, state, checked_at, created_at, updated_at)
  values (p_account_id, p_tenant_id, p_provider,
          case when v_current is null then 'open' else 'closed' end,
          date_trunc('milliseconds', v_now), v_now, v_now)
  on conflict on constraint payment_accounts_pkey do nothing;
  if not found and p_account_id is distinct from v_current then
    raise exception 'ACCOUNT_TAKEN';
  end if;
  return query
    select a.provider, a.account_id, a.state, a.checked_at, a.updated_at
      from platform.payment_accounts a
     where a.account_id = coalesce(v_current, p_account_id);
end
$fn$;

-- Stores what an account of the tenant may do: true when it is as asked afterwards. A closed row
-- never changes again, not even its times: `closed` on it answers true, another state false.
-- On a row that is not closed `closed` always wins, whatever the time. Another state is stored only
-- when `p_asked_at` is not older than the look that is stored, so an old answer that arrives late
-- changes nothing. A time still to come was not given by `payment_account_get` and is refused:
-- stored, it would shut out every later look. With `closed` such a time, or none, counts as now,
-- and the time never goes back.
create function platform_api.payment_account_set(
  p_tenant_id pg_catalog.uuid,
  p_account_id pg_catalog.text,
  p_state pg_catalog.text,
  p_asked_at pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz := date_trunc('milliseconds', clock_timestamp());
  v_asked pg_catalog.timestamptz := date_trunc('milliseconds', p_asked_at);
begin
  update platform.payment_accounts a
     set state = p_state,
         checked_at = greatest(a.checked_at, least(v_asked, v_now)),
         updated_at = clock_timestamp()
   where a.tenant_id = p_tenant_id and a.account_id = p_account_id and a.state <> 'closed'
     and (p_state = 'closed' or (v_asked >= a.checked_at and v_asked <= v_now));
  if found then
    return true;
  end if;
  return p_state is not distinct from 'closed' and exists (
    select 1 from platform.payment_accounts a
     where a.tenant_id = p_tenant_id and a.account_id = p_account_id and a.state = 'closed'
  );
end
$fn$;

revoke all on function platform_api.payment_account_get(pg_catalog.uuid) from public;
revoke all on function platform_api.payment_account_find(pg_catalog.text) from public;
revoke all on function platform_api.payment_account_put(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) from public;
revoke all on function platform_api.payment_account_set(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz
) from public;
grant execute on function platform_api.payment_account_get(pg_catalog.uuid)
  to erp_client, erp_admin;
grant execute on function platform_api.payment_account_find(pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.payment_account_put(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text
) to erp_client, erp_admin;
grant execute on function platform_api.payment_account_set(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
