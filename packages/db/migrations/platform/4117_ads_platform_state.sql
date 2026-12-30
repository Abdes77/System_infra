-- Advertising (track TADS, docs/design/part-41.md 4.9 and 7, autobuild/SPEC.md Q41.1117, Q41.1136 and
-- Q41.1137, step TADSS05b): whether a platform is stopped, sealed or in a breaker, the ceiling on
-- what all tenants together may still spend, and the failures that open the breaker.
-- Rights and functions as in 4115: erp_client holds no privilege on the tables and reaches them
-- through the functions below only (pg_temp last, every type schema-qualified, granted by name);
-- erp_admin gets the table verbs through the default privileges of 0001 (`tenants.delete` and
-- `pnpm ads:switch` need them). The functions trust the caller with the tenant id
-- (docs/contracts/tenancy.md §3); a closed or unknown tenant writes nothing.
--
-- Order of locks: a row of `ads_platforms`, then the tenant, then rows of `ads_exposure` and
-- `ads_failures`; `tenants.delete` takes the tenant, then the rows, and never a row of
-- `ads_platforms`. `ads_failure_note` locks the tenant itself, because it deletes rows that are
-- there before it writes a new one. The others read the tenant without a lock: they touch one row,
-- and only a new one needs the tenant (its foreign key), which the deletion does not see yet.

-- One row for each platform and one, `all`, that counts for every platform.
create table platform.ads_platforms (
  platform text not null,
  stopped_at timestamptz,
  stopped_by uuid,
  reason text,
  sealed_at timestamptz,
  breaker_until timestamptz,
  breaker_reason text,
  exposure_max_usd_cents bigint,
  updated_at timestamptz not null default now(),
  constraint ads_platforms_pkey primary key (platform),
  -- The same lists as ADS_PLATFORM_KEYS and ADS_BREAKER_REASONS in packages/db/src/ads-lists.ts.
  constraint ads_platforms_platform_check check (platform in (
    'google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon', 'all'
  )),
  constraint ads_platforms_breaker_reason_check check (breaker_reason in ('failures', 'over_limit')),
  constraint ads_platforms_breaker_check
    check ((breaker_until is null) = (breaker_reason is null)),
  constraint ads_platforms_exposure_max_check check (
    exposure_max_usd_cents is null
    or (platform = 'all' and exposure_max_usd_cents between 0 and 9007199254740991)
  ),
  -- Nothing is later than infinity, so `updated_at` could move forward no more.
  constraint ads_platforms_updated_at_check check (isfinite(updated_at))
);
-- Every value null: nothing is stopped, and without a ceiling there is no managed spending.
insert into platform.ads_platforms (platform)
values ('google'), ('meta'), ('microsoft'), ('tiktok'), ('linkedin'), ('amazon'), ('all');

-- `updated_at` moves strictly forward at every write, whoever writes and whatever time it gives:
-- the later of that time and the old value + 1 ms (staff's screen compares milliseconds).
create function platform.ads_platforms_touch()
returns trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  new.updated_at := greatest(
    new.updated_at, old.updated_at + '1 millisecond'::pg_catalog.interval
  );
  return new;
end
$fn$;
create trigger ads_platforms_touch
  before update on platform.ads_platforms
  for each row execute function platform.ads_platforms_touch();

-- What the managed accounts of a tenant may still spend at worst, in US cents. `budget_usd_cents`
-- is a hint for the order in which a stop wakes the tenants, and nothing else: no function below
-- counts it as exposure.
create table platform.ads_exposure (
  tenant_id uuid not null,
  worst_usd_cents bigint not null,
  budget_usd_cents bigint not null default 0,
  constraint ads_exposure_pkey primary key (tenant_id),
  constraint ads_exposure_tenant_id_fkey foreign key (tenant_id) references platform.tenants (id),
  constraint ads_exposure_worst_usd_cents_check
    check (worst_usd_cents between 0 and 9007199254740991),
  constraint ads_exposure_budget_usd_cents_check
    check (budget_usd_cents between 0 and 9007199254740991)
);

-- The failed changes of the last day, one row each.
create table platform.ads_failures (
  id uuid not null default gen_random_uuid(),
  platform text not null,
  tenant_id uuid not null,
  at timestamptz not null,
  constraint ads_failures_pkey primary key (id),
  constraint ads_failures_platform_check check (platform in (
    'google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'
  )),
  constraint ads_failures_tenant_id_fkey foreign key (tenant_id) references platform.tenants (id)
);
create index ads_failures_at_idx on platform.ads_failures (at, platform);
create index ads_failures_tenant_id_idx on platform.ads_failures (tenant_id);

-- Whether a platform is stopped, sealed or in a breaker, the row `all` counted in; `all` itself
-- may be asked for. It writes nothing. `UNKNOWN_PLATFORM` without the platform's row or the row
-- `all`: "not stopped" is never said of something nobody could stop.
create function platform_api.ads_platform_state(
  p_platform pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns table (stopped pg_catalog.bool, sealed pg_catalog.bool, breaker pg_catalog.bool)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz := platform.ads_checked_now(p_now);
begin
  return query
    select one.stopped_at is not null or every.stopped_at is not null,
           one.sealed_at is not null or every.sealed_at is not null,
           coalesce(one.breaker_until > v_now, false)
             or coalesce(every.breaker_until > v_now, false)
      from platform.ads_platforms one
      join platform.ads_platforms every on every.platform = 'all'
     where one.platform = p_platform;
  if not found then
    raise exception 'UNKNOWN_PLATFORM';
  end if;
end
$fn$;

-- Asks for room under the ceiling: true when the value stands afterwards. The row `all` is locked
-- first, so that one caller at a time reads the sum.
-- Not `p_exact`: the higher of the old and the new value is written; false, and nothing is
-- written, without a ceiling or when the sum of all tenants would pass it with that value.
-- `p_exact`: the value is written as it is. A lower one always is, whatever the ceiling; a higher
-- one needs room as above. The caller holds the tenant's row lock on `ads_settings`, as a claim
-- does, or a raise of the same moment would be lost.
create function platform_api.ads_exposure_put(
  p_tenant_id pg_catalog.uuid,
  p_usd_cents pg_catalog.int8,
  p_exact pg_catalog.bool default false
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_exact pg_catalog.bool := coalesce(p_exact, false);
  v_max pg_catalog.int8;
  v_old pg_catalog.int8;
  v_others pg_catalog.numeric;
  v_new pg_catalog.int8;
begin
  if p_usd_cents is null or p_usd_cents not between 0 and 9007199254740991 then
    raise exception 'INVALID_AMOUNT';
  end if;
  -- With one snapshot for the whole transaction the sum below would not see what was committed
  -- while this call waited for the lock.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'ads_exposure_put needs a read committed transaction';
  end if;
  select p.exposure_max_usd_cents into v_max
    from platform.ads_platforms p where p.platform = 'all' for update;
  perform 1 from platform.tenants t where t.id = p_tenant_id and t.status = 'active';
  if not found then
    return false;
  end if;
  select coalesce(max(e.worst_usd_cents) filter (where e.tenant_id = p_tenant_id), 0),
         coalesce(sum(e.worst_usd_cents) filter (where e.tenant_id <> p_tenant_id), 0)
    into v_old, v_others
    from platform.ads_exposure e;
  v_new := case when v_exact then p_usd_cents else greatest(v_old, p_usd_cents) end;
  if not (v_exact and v_new <= v_old) and (v_max is null or v_others + v_new > v_max) then
    return false;
  end if;
  insert into platform.ads_exposure as e (tenant_id, worst_usd_cents)
  values (p_tenant_id, v_new)
  on conflict (tenant_id) do update set worst_usd_cents = excluded.worst_usd_cents;
  return true;
exception when foreign_key_violation then
  -- The tenant was deleted in between.
  return false;
end
$fn$;

-- Writes the hint of one tenant, a new row with no exposure. It takes no lock on the row `all`.
create function platform_api.ads_budget_note(
  p_tenant_id pg_catalog.uuid,
  p_usd_cents pg_catalog.int8
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_usd_cents is null or p_usd_cents not between 0 and 9007199254740991 then
    raise exception 'INVALID_AMOUNT';
  end if;
  insert into platform.ads_exposure as e (tenant_id, worst_usd_cents, budget_usd_cents)
  select t.id, 0, p_usd_cents from platform.tenants t
   where t.id = p_tenant_id and t.status = 'active'
  on conflict (tenant_id) do update set budget_usd_cents = excluded.budget_usd_cents;
exception when foreign_key_violation then
  -- The tenant was deleted in between.
  null;
end
$fn$;

-- Notes one failed change and answers whether the breaker of the platform opened just now: more
-- than 20 failures in the 10 minutes before `p_now`, at most 7 of each tenant, set it to 60 minutes
-- from now. A breaker that ends later, or never, stays as it is. The platform's row is locked
-- first, so that of two failures at one moment the second counts the first.
create function platform_api.ads_failure_note(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz := platform.ads_checked_now(p_now);
  v_until pg_catalog.timestamptz := v_now + '60 minutes'::pg_catalog.interval;
  v_was pg_catalog.timestamptz;
  v_count pg_catalog.numeric;
begin
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'ads_failure_note needs a read committed transaction';
  end if;
  select p.breaker_until into v_was
    from platform.ads_platforms p
   where p.platform = p_platform and p.platform <> 'all' for update;
  if not found then
    raise exception 'UNKNOWN_PLATFORM';
  end if;
  -- Before the old rows: some may be this tenant's, and a deletion that has the tenant wants them.
  perform 1 from platform.tenants t
    where t.id = p_tenant_id and t.status = 'active'
      for key share;
  if not found then
    return false;
  end if;
  -- Rows of any platform and tenant: one that another call or a deletion holds is passed by.
  with old as materialized (
    select f.id from platform.ads_failures f
     where f.at < v_now - '1 day'::pg_catalog.interval
     order by f.at
     limit 100
       for update skip locked
  )
  delete from platform.ads_failures f using old o where f.id = o.id;
  insert into platform.ads_failures (platform, tenant_id, at) values (p_platform, p_tenant_id, v_now);
  -- No upper bound: a call that waited for the lock may bring an earlier time than one before it,
  -- and must count that one.
  select sum(least(x.n, 7)) into v_count
    from (select count(*) as n from platform.ads_failures f
           where f.platform = p_platform and f.at > v_now - '10 minutes'::pg_catalog.interval
           group by f.tenant_id) x;
  if v_count <= 20 or v_was >= v_until then
    return false;
  end if;
  update platform.ads_platforms p
     set breaker_until = v_until, breaker_reason = 'failures', updated_at = v_now
   where p.platform = p_platform;
  return v_was is null or v_was <= v_now;
end
$fn$;

-- Opens the breaker of a platform until staff close it, and answers whether that happened just
-- now: true also when it was open for some minutes only, false when it was open for ever. That
-- case writes too, so that `updated_at` shows staff that there was one more reason.
create function platform_api.ads_breaker_open(
  p_platform pg_catalog.text,
  p_tenant_id pg_catalog.uuid,
  p_reason pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz := platform.ads_checked_now(p_now);
  v_was pg_catalog.timestamptz;
begin
  if p_reason is distinct from 'over_limit' then
    raise exception 'INVALID_REASON';
  end if;
  select p.breaker_until into v_was
    from platform.ads_platforms p
   where p.platform = p_platform and p.platform <> 'all' for update;
  if not found then
    raise exception 'UNKNOWN_PLATFORM';
  end if;
  perform 1 from platform.tenants t where t.id = p_tenant_id and t.status = 'active';
  if not found then
    return false;
  end if;
  update platform.ads_platforms p
     set breaker_until = 'infinity', breaker_reason = p_reason, updated_at = v_now
   where p.platform = p_platform;
  return v_was is distinct from 'infinity';
end
$fn$;

revoke all on function platform.ads_platforms_touch() from public, erp_client, erp_admin;
revoke all on function platform_api.ads_platform_state(pg_catalog.text, pg_catalog.timestamptz)
  from public;
revoke all on function platform_api.ads_exposure_put(
  pg_catalog.uuid, pg_catalog.int8, pg_catalog.bool
) from public;
revoke all on function platform_api.ads_budget_note(pg_catalog.uuid, pg_catalog.int8) from public;
revoke all on function platform_api.ads_failure_note(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_breaker_open(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) from public;
grant execute on function platform_api.ads_platform_state(pg_catalog.text, pg_catalog.timestamptz)
  to erp_client, erp_admin;
grant execute on function platform_api.ads_exposure_put(
  pg_catalog.uuid, pg_catalog.int8, pg_catalog.bool
) to erp_client, erp_admin;
grant execute on function platform_api.ads_budget_note(pg_catalog.uuid, pg_catalog.int8)
  to erp_client, erp_admin;
grant execute on function platform_api.ads_failure_note(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_breaker_open(
  pg_catalog.text, pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
