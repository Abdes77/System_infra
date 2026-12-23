-- Payments (track TWS9, autobuild/SPEC.md Q45.901, Q45.902): which connected account belongs to
-- which tenant, and what it may do. `platform.payment_accounts` holds the current account of a
-- tenant; `platform.payment_account_owners` holds every account a tenant ever had, so an account
-- once bound to a tenant is never bound to another one, also after the tenant disconnected or
-- replaced it, and a late event still finds its own tenant (docs/DECISIONS.md, TWS9S02).
-- Built on the pattern of `platform.schedule_hook_routes` (migration 3722): erp_client holds no
-- privilege on the tables and reaches them only through the four functions below
-- (docs/HOWTO.md, "How to add a definer function": pg_temp last, every type schema-qualified,
-- granted by name); erp_admin gets the table verbs through the default privileges of 0001 (the
-- tenant deletion removes the tenant's rows). The functions trust the caller with the tenant id
-- (docs/contracts/tenancy.md §3).
--
-- Every time compared here is this database's own: the caller takes `asked_at` from
-- `payment_account_get`, asks the provider, and hands that time back to `payment_account_set`.
-- These times are whole milliseconds, because a caller's `Date` holds no more: with microseconds
-- a look begun just after a stored one would come back older than it.
create table platform.payment_accounts (
  tenant_id uuid primary key references platform.tenants (id),
  provider text not null,
  account_id text not null,
  state text not null,
  checked_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_accounts_account_id_key unique (account_id),
  constraint payment_accounts_provider_check check (provider in ('stripe')),
  constraint payment_accounts_account_id_check
    check (char_length(account_id) between 1 and 100 and account_id ~ '^[A-Za-z0-9_]+$'),
  constraint payment_accounts_state_check
    check (state in ('open', 'ready', 'limited', 'closed'))
);

-- Rows are only inserted, and removed when the tenant is deleted.
create table platform.payment_account_owners (
  account_id text primary key,
  tenant_id uuid not null references platform.tenants (id),
  created_at timestamptz not null default now(),
  constraint payment_account_owners_account_id_check
    check (char_length(account_id) between 1 and 100 and account_id ~ '^[A-Za-z0-9_]+$')
);
create index payment_account_owners_tenant_idx on platform.payment_account_owners (tenant_id);

-- The tenant's current account, how many accounts it ever had, and the time of this look
-- (`asked_at`, for `payment_account_set`). No row for a tenant without an account.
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
         (select count(*)::pg_catalog.int4 from platform.payment_account_owners o
           where o.tenant_id = a.tenant_id),
         date_trunc('milliseconds', clock_timestamp())
    from platform.payment_accounts a
   where a.tenant_id = p_tenant_id
$fn$;

-- The tenant an account belongs or ever belonged to; no row for an unknown one. Nothing else.
create function platform_api.payment_account_find(p_account_id pg_catalog.text)
returns table (tenant_id pg_catalog.uuid)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select o.tenant_id from platform.payment_account_owners o where o.account_id = p_account_id
$fn$;

-- Binds the account to the tenant and answers the tenant's row as it is afterwards. The account
-- is claimed first: owned by another tenant, now or ever, is `ACCOUNT_TAKEN`. A tenant without a
-- row, or with a `closed` one, gets this account in state `open`; a row in another state stays as
-- it is, so of two calls at once one account wins and both callers see it. An unknown or closed
-- tenant: `TENANT_NOT_FOUND`. The lock on the tenant row puts the calls for one tenant in a line
-- and holds off its deletion; two tenants claiming one free account at once are settled by the
-- primary key (the second waits for the first, then finds its row).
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
  v_state pg_catalog.text;
  v_now pg_catalog.timestamptz;
begin
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for no key update;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  insert into platform.payment_account_owners (account_id, tenant_id)
  values (p_account_id, p_tenant_id)
  on conflict do nothing;
  perform 1 from platform.payment_account_owners o
    where o.account_id = p_account_id and o.tenant_id = p_tenant_id;
  if not found then
    raise exception 'ACCOUNT_TAKEN';
  end if;
  select a.state into v_state from platform.payment_accounts a
    where a.tenant_id = p_tenant_id
      for no key update;
  v_now := clock_timestamp();
  if v_state is null then
    insert into platform.payment_accounts
      (tenant_id, provider, account_id, state, checked_at, created_at, updated_at)
    values (p_tenant_id, p_provider, p_account_id, 'open', date_trunc('milliseconds', v_now),
            v_now, v_now);
  elsif v_state = 'closed' then
    update platform.payment_accounts a
       set provider = p_provider, account_id = p_account_id, state = 'open',
           checked_at = date_trunc('milliseconds', v_now), updated_at = v_now
     where a.tenant_id = p_tenant_id;
  end if;
  return query
    select a.provider, a.account_id, a.state, a.checked_at, a.updated_at
      from platform.payment_accounts a
     where a.tenant_id = p_tenant_id;
end
$fn$;

-- Stores what the account may do: true when it was stored. Only for the tenant's current account.
-- `closed` always wins, whatever the time. Another state is stored only on a row that is not
-- `closed` (only `payment_account_put` opens again) and only when `p_asked_at` is not older than
-- the look that is stored, so an old answer that arrives late changes nothing. A time still to
-- come was not given by `payment_account_get` and is refused: stored, it would shut out every
-- later look. With `closed` such a time, or none, counts as now, and the time never goes back.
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
   where a.tenant_id = p_tenant_id and a.account_id = p_account_id
     and (p_state = 'closed'
          or (a.state <> 'closed' and v_asked >= a.checked_at and v_asked <= v_now));
  return found;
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
