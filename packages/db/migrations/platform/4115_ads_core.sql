-- Advertising (track TADS, docs/design/part-41.md 7, autobuild/SPEC.md Q41.1106 and Q41.1117, step
-- TADSS05a): which tenants are due for which run, and the check of the time a caller names.
-- erp_client holds no privilege on the tables and reaches `ads_due` only through the four functions
-- below (docs/HOWTO.md, "How to add a definer function": pg_temp last, every type
-- schema-qualified, granted by name); erp_admin gets the table verbs on `ads_due` through the
-- default privileges of 0001 (the tenant deletion and `pnpm ads:switch` need them). The functions
-- trust the caller with the tenant id (docs/contracts/tenancy.md §3), and each one that takes one
-- touches only the row of that tenant.
--
-- The rule of a row: PUT WAKES, BEGIN TAKES, DONE MOVES LATER.
-- `due_at` is a hint, never the state of anything: a run reads what is to be done from the tenant's
-- own tables. `woken` says that someone put a wake-up which no run has taken yet; only
-- `ads_due_begin` clears it, and while it stands `ads_due_done` leaves the row alone.
create table platform.ads_due (
  tenant_id uuid not null,
  kind text not null,
  due_at timestamptz not null,
  woken boolean not null,
  constraint ads_due_pkey primary key (tenant_id, kind),
  constraint ads_due_tenant_id_fkey foreign key (tenant_id) references platform.tenants (id),
  -- The same list as ADS_DUE_KINDS in packages/db/src/ads-lists.ts.
  constraint ads_due_kind_check check (kind in (
    'watch', 'figures', 'structure', 'end_days', 'accounts', 'deposits', 'decide', 'plan', 'leads'
  ))
);
create index ads_due_kind_due_at_idx on platform.ads_due (kind, due_at);

-- One row here lets the functions of advertising take any time. It is made empty, no migration or
-- code fills it, and no app role has a right on it: only its owner can, in a scratch database of a
-- test. A setting would not do, because every role can set one.
create table platform.ads_test_clock (
  only_row boolean not null,
  constraint ads_test_clock_pkey primary key (only_row),
  constraint ads_test_clock_only_row_check check (only_row)
);
revoke all on table platform.ads_test_clock from public, erp_client, erp_admin;

-- The time a function of advertising works with: `p_now`, or the database's own for null. A time
-- more than 5 minutes from the real one is refused with `ADS_CLOCK`, unless `ads_test_clock` has
-- its row. Called by definer functions only; no app role may execute it.
create function platform.ads_checked_now(p_now pg_catalog.timestamptz)
returns pg_catalog.timestamptz
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_real pg_catalog.timestamptz := pg_catalog.clock_timestamp();
begin
  if p_now is null then
    return v_real;
  end if;
  if p_now between v_real - '5 minutes'::pg_catalog.interval
               and v_real + '5 minutes'::pg_catalog.interval then
    return p_now;
  end if;
  perform 1 from platform.ads_test_clock c where c.only_row;
  if not found then
    raise exception 'ADS_CLOCK';
  end if;
  return p_now;
end
$fn$;

-- The wake-up: the earlier of the old and the new time, and `woken`. `TENANT_NOT_FOUND` for an
-- unknown tenant. The row of a tenant that is not active is kept: it is named once it is active.
-- `tenants.delete` locks the tenant, then the rows. No lock on the tenant is needed here for that: a
-- row that is there is changed without the tenant, and a new one, whose foreign key waits for the
-- tenant, is not seen by the deletion yet.
create function platform_api.ads_due_put(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_due_at pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  insert into platform.ads_due as d (tenant_id, kind, due_at, woken)
  values (p_tenant_id, p_kind, p_due_at, true)
  on conflict (tenant_id, kind) do update
    set due_at = least(d.due_at, excluded.due_at), woken = true;
exception when foreign_key_violation then
  raise exception 'TENANT_NOT_FOUND';
end
$fn$;

-- The claim of a schedule: up to `p_limit` active tenants of the database `p_database_id` whose
-- `kind` is due at `p_now`, in the order of `due_at`, then of the id. Each is moved 10 minutes
-- ahead, so a run that never comes or dies is asked for again; a row another call holds is passed
-- by. `woken` stays as it is: the queue drops the send while a run of the same key is there, and a
-- claim that cleared the mark would lose the wake-up. It answers ids of many tenants, nothing else.
create function platform_api.ads_due_tenants(
  p_kind pg_catalog.text,
  p_limit pg_catalog.int4,
  p_database_id pg_catalog.text,
  p_now pg_catalog.timestamptz
)
returns table (tenant_id pg_catalog.uuid)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz;
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'INVALID_LIMIT';
  end if;
  v_now := platform.ads_checked_now(p_now);
  return query
    with picked as materialized (
      select d.tenant_id, d.due_at
        from platform.ads_due d
        join platform.tenants t on t.id = d.tenant_id
       where d.kind = p_kind and d.due_at <= v_now
         and t.status = 'active' and t.database_id = p_database_id
       order by d.due_at, d.tenant_id
       limit p_limit
         for update of d skip locked
    ), moved as (
      update platform.ads_due d
         set due_at = v_now + '10 minutes'::pg_catalog.interval
        from picked p
       where d.tenant_id = p.tenant_id and d.kind = p_kind
      returning d.tenant_id, p.due_at as was_due_at
    )
    select m.tenant_id from moved m order by m.was_due_at, m.tenant_id;
end
$fn$;

-- The first act of a run, before it reads anything: it takes the wake-ups put so far. One
-- that is not committed yet is not seen and stays: a run too many, never one too few. Without a
-- row nothing happens.
create function platform_api.ads_due_begin(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.ads_due d set woken = false
   where d.tenant_id = p_tenant_id and d.kind = p_kind and d.woken;
end
$fn$;

-- The end of a run: writes the next time, also a later one, unless a wake-up came since the begin;
-- then the row stays as it is. A run that had no row gets one, or its next time would be lost.
-- `TENANT_NOT_FOUND` for an unknown tenant.
create function platform_api.ads_due_done(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_next_due_at pg_catalog.timestamptz
)
returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  insert into platform.ads_due as d (tenant_id, kind, due_at, woken)
  values (p_tenant_id, p_kind, p_next_due_at, false)
  on conflict (tenant_id, kind) do update
    set due_at = excluded.due_at
    where not d.woken;
exception when foreign_key_violation then
  raise exception 'TENANT_NOT_FOUND';
end
$fn$;

revoke all on function platform.ads_checked_now(pg_catalog.timestamptz)
  from public, erp_client, erp_admin;
revoke all on function platform_api.ads_due_put(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_due_tenants(
  pg_catalog.text, pg_catalog.int4, pg_catalog.text, pg_catalog.timestamptz
) from public;
revoke all on function platform_api.ads_due_begin(pg_catalog.uuid, pg_catalog.text) from public;
revoke all on function platform_api.ads_due_done(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) from public;
grant execute on function platform_api.ads_due_put(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_due_tenants(
  pg_catalog.text, pg_catalog.int4, pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
grant execute on function platform_api.ads_due_begin(pg_catalog.uuid, pg_catalog.text)
  to erp_client, erp_admin;
grant execute on function platform_api.ads_due_done(
  pg_catalog.uuid, pg_catalog.text, pg_catalog.timestamptz
) to erp_client, erp_admin;
