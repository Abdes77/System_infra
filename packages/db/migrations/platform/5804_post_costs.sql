-- What posting costs the owner's company at others: requests to X, which charges for each, and
-- pictures made by a model (track TPO1, docs/design/part-58.md sections 4 and 8, "Costs"). One ceiling
-- for all tenants together, per purpose and month, set by staff. Whoever is about to spend reserves
-- the most it can cost first (`post_cost_begin`) and settles it afterwards (`post_cost_end`).
-- Amounts are millionths of a US dollar, as the names of the columns say: a cost of the owner's
-- company, no tenant's money.
--
-- erp_client holds no right on the tables and reaches them only through the two functions; erp_admin
-- gets the table verbs through the default privileges of 0001 and changes the ceiling directly.
-- Whoever writes a row of `post_cost_limits` takes the lock of its purpose first, in these words:
--   pg_catalog.pg_advisory_xact_lock(
--     pg_catalog.hashtextextended('platform.post_costs:' || <purpose>, 0))
-- There is no row of the purpose, only one for each month. Without this lock a caller that waits over
-- midnight on the last of a month decides on a row it never locked, and a ceiling that staff change
-- meanwhile is lost when the row of the new month is copied from the old one.
create table platform.post_cost_limits (
  purpose text not null,
  -- The first day of the month, in UTC (`platform.post_month`).
  month date not null,
  -- Null: none set, so nothing is spent.
  ceiling_micro_usd bigint,
  -- What is settled and what is still reserved, together. It stands here and not in the ledger, so
  -- that it does not fall when the rows of a deleted tenant go.
  used_micro_usd bigint not null default 0,
  -- Counts the changes of the ceiling; a new month carries it on with the ceiling.
  rev bigint not null default 1,
  -- Who set the ceiling, and when; carried on with it too.
  set_by uuid not null,
  at timestamptz not null default clock_timestamp(),
  primary key (purpose, month),
  constraint post_cost_limits_purpose_check check (purpose in ('x', 'pictures')),
  constraint post_cost_limits_month_check check (extract(day from month) = 1),
  -- At most 2^53 - 1, so that JavaScript holds each as a number.
  constraint post_cost_limits_ceiling_check
    check (ceiling_micro_usd between 0 and 9007199254740991),
  constraint post_cost_limits_used_check check (used_micro_usd between 0 and 9007199254740991),
  constraint post_cost_limits_rev_check check (rev between 1 and 9007199254740991)
);

-- One row for each reservation. `tenant_id` has no foreign key: the deletion of a tenant removes its
-- rows (packages/server-admin/src/lifecycle/delete.ts).
create table platform.post_costs (
  -- Made by the caller, so that a call whose answer was lost can be made again.
  id uuid primary key,
  purpose text not null,
  -- The month whose ceiling it counts against, also when it is settled in the next one.
  month date not null,
  tenant_id uuid not null,
  reserved_micro_usd bigint not null,
  -- Null until it is settled; until then the reservation counts in full.
  cost_micro_usd bigint,
  -- What the cost was above the reservation.
  excess_micro_usd bigint not null default 0,
  at timestamptz not null,
  ended_at timestamptz,
  constraint post_costs_purpose_check check (purpose in ('x', 'pictures')),
  constraint post_costs_month_check check (extract(day from month) = 1),
  constraint post_costs_reserved_check check (reserved_micro_usd between 1 and 1000000000),
  constraint post_costs_cost_check check (cost_micro_usd between 0 and 1000000000000),
  constraint post_costs_excess_check
    check (excess_micro_usd = greatest(coalesce(cost_micro_usd, 0) - reserved_micro_usd, 0)),
  constraint post_costs_ended_check check ((cost_micro_usd is null) = (ended_at is null))
);
create index post_costs_tenant_idx on platform.post_costs (tenant_id);
create index post_costs_unsettled_idx on platform.post_costs (purpose, month)
  where cost_micro_usd is null;

-- The month of a time, as its first day: in UTC, whatever the zone of the session is.
create function platform.post_month(p_at pg_catalog.timestamptz)
returns pg_catalog.date
language sql
immutable
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select pg_catalog.date_trunc('month', p_at at time zone 'UTC')::pg_catalog.date
$fn$;
revoke all on function platform.post_month(pg_catalog.timestamptz)
  from public, erp_admin, erp_client;

-- Reserves `p_micro_usd` under the ceiling of the purpose in this month. Answers the id when it is
-- booked, null when it is not: it would pass the ceiling, or none is set. Never an amount.
-- - The first call of a month makes its row from the newest earlier one, with nothing used: a ceiling
--   holds until staff change it.
-- - The same call again (its answer was lost) answers the same id and counts once, while the
--   reservation is not settled. `POST_COST_TAKEN`: the id stands for another tenant, purpose or
--   amount, or it is settled; begin, end with 0 and begin again would pass every ceiling.
-- - A reservation nobody settles counts in full for ever; nothing frees it.
-- - `POST_COST_INPUT`: no id, a purpose outside the two (answered null, a misspelled one would look
--   like a used up ceiling for ever), an amount below 1 or above 1,000,000,000 (1,000 dollars: a
--   mistake of unit must not use up the month). `TENANT_NOT_FOUND`: no such tenant.
-- Locks, always in this order: the tenant, the purpose, the id, the row of the month, the row of the
-- ledger. Two calls with one id for two purposes hold two different locks of a purpose; without the
-- one of the id the second would wait inside its insert, with a time from before the wait. The month
-- and the time are read after the last wait: when the month changed in a wait for a row, it starts
-- again with the new one.
-- It runs by itself, never inside a longer transaction of the caller: its locks are everybody's.
-- It trusts the caller with the tenant id (docs/contracts/tenancy.md section 3).
create function platform_api.post_cost_begin(
  p_id pg_catalog.uuid,
  p_tenant pg_catalog.uuid,
  p_purpose pg_catalog.text,
  p_micro_usd pg_catalog.int8
)
returns pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_month pg_catalog.date;
  v_ceiling pg_catalog.int8;
  v_used pg_catalog.int8;
  v_known pg_catalog.bool;
  v_same pg_catalog.bool;
  v_at pg_catalog.timestamptz;
begin
  if p_id is null or p_purpose is null or p_purpose not in ('x', 'pictures')
     or p_micro_usd is null or p_micro_usd < 1 or p_micro_usd > 1000000000 then
    raise exception 'POST_COST_INPUT';
  end if;
  -- The lock holds off only the deletion of the tenant.
  perform 1 from platform.tenants t where t.id = p_tenant for key share;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.post_costs:' || p_purpose, 0)
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.post_costs.id:' || p_id::pg_catalog.text, 0)
  );
  loop
    v_month := platform.post_month(pg_catalog.clock_timestamp());
    insert into platform.post_cost_limits
      (purpose, month, ceiling_micro_usd, used_micro_usd, rev, set_by, at)
    select l.purpose, v_month, l.ceiling_micro_usd, 0, l.rev, l.set_by, l.at
      from platform.post_cost_limits l
     where l.purpose = p_purpose and l.month < v_month
     order by l.month desc
     limit 1
    on conflict (purpose, month) do nothing;
    -- Both null when staff never set a ceiling: there is no row then.
    select l.ceiling_micro_usd, l.used_micro_usd into v_ceiling, v_used
      from platform.post_cost_limits l
     where l.purpose = p_purpose and l.month = v_month
       for update;
    select c.tenant_id = p_tenant and c.purpose = p_purpose and c.reserved_micro_usd = p_micro_usd
           and c.cost_micro_usd is null
      into v_same
      from platform.post_costs c
     where c.id = p_id
       for update;
    v_known := found;
    v_at := pg_catalog.clock_timestamp();
    exit when platform.post_month(v_at) = v_month;
  end loop;

  if v_known then
    if not v_same then
      raise exception 'POST_COST_TAKEN';
    end if;
    return p_id;
  end if;
  -- `is not true`, for a missing ceiling makes the comparison null, and null must refuse.
  if (v_used + p_micro_usd <= v_ceiling) is not true then
    return null;
  end if;
  insert into platform.post_costs (id, purpose, month, tenant_id, reserved_micro_usd, at)
  values (p_id, p_purpose, v_month, p_tenant, p_micro_usd, v_at);
  update platform.post_cost_limits l
     set used_micro_usd = l.used_micro_usd + p_micro_usd
   where l.purpose = p_purpose and l.month = v_month;
  return p_id;
end
$fn$;

-- Settles a reservation at what it really cost, in the month it was made in. Answers true once; false
-- for one that is settled, and for an id that is not of this tenant.
-- - A cost above the reservation is booked as it is, also past the ceiling, so that the sum stays
--   true; the difference stands in `excess_micro_usd`.
-- - `POST_COST_INPUT`: no id, no amount, one below 0 or above 1,000,000,000,000. 0 says that nothing
--   was sent. After an error nothing is settled, so the reservation goes on counting in full.
-- - `TENANT_NOT_FOUND`: the tenant was deleted meanwhile, and its rows with it. The reservation stays
--   in the sum in full; a cost above it is lost. The caller counts it as booked and does not repeat
--   the call.
-- Purpose and month are read without a lock first (they never change), then the locks are taken in
-- the order of `post_cost_begin` and the row is read again. Without the row of its month, which only a
-- change by hand can remove, it raises (P0002).
create function platform_api.post_cost_end(
  p_id pg_catalog.uuid,
  p_tenant pg_catalog.uuid,
  p_micro_usd pg_catalog.int8
)
returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_purpose pg_catalog.text;
  v_month pg_catalog.date;
  v_reserved pg_catalog.int8;
begin
  if p_id is null or p_micro_usd is null or p_micro_usd < 0 or p_micro_usd > 1000000000000 then
    raise exception 'POST_COST_INPUT';
  end if;
  perform 1 from platform.tenants t where t.id = p_tenant for key share;
  if not found then
    raise exception 'TENANT_NOT_FOUND';
  end if;
  select c.purpose, c.month into v_purpose, v_month
    from platform.post_costs c
   where c.id = p_id and c.tenant_id = p_tenant;
  if not found then
    return false;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.post_costs:' || v_purpose, 0)
  );
  select l.month into strict v_month
    from platform.post_cost_limits l
   where l.purpose = v_purpose and l.month = v_month
     for update;
  select c.reserved_micro_usd into v_reserved
    from platform.post_costs c
   where c.id = p_id and c.tenant_id = p_tenant and c.cost_micro_usd is null
     for update;
  if not found then
    return false;
  end if;
  update platform.post_costs c
     set cost_micro_usd = p_micro_usd,
         excess_micro_usd = greatest(p_micro_usd - v_reserved, 0),
         ended_at = pg_catalog.clock_timestamp()
   where c.id = p_id;
  update platform.post_cost_limits l
     set used_micro_usd = l.used_micro_usd + p_micro_usd - v_reserved
   where l.purpose = v_purpose and l.month = v_month;
  return true;
end
$fn$;

-- The client role only, as `post_switch` (5800).
revoke all on function platform_api.post_cost_begin(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.int8
) from public, erp_admin;
revoke all on function platform_api.post_cost_end(pg_catalog.uuid, pg_catalog.uuid, pg_catalog.int8)
  from public, erp_admin;
grant execute on function platform_api.post_cost_begin(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.text, pg_catalog.int8
) to erp_client;
grant execute on function platform_api.post_cost_end(
  pg_catalog.uuid, pg_catalog.uuid, pg_catalog.int8
) to erp_client;
