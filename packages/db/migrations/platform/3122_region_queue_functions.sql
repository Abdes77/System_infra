-- The queue of what a region must be told (docs/design/part-31.md 2.24 and 3.4, track TS7E, step
-- TS7ES02a, requirement Q31.61; the corrections C9 and C20 to C22 of the plan). The sender claims
-- what waits in `platform.region_pending`, delivers it and settles exactly what it sent. The marks of
-- 3120 are folded into that table by whoever claims.
--   * One advisory lock of the transaction stands before the first row of every function that writes
--     more than one row of `region_pending`: a sweep half-way through the rows of a tenant and a
--     claim of that tenant would else wait for each other.
--   * `marked_at` says which change was sent, to the microsecond, and every fold moves it on, also
--     the fold of a mark that is older than the row: a mark has the time of its insert, not of its
--     commit. So `region_pending_done` never deletes a row that was marked again meanwhile.
--   * Ages count from `first_marked_at`, the oldest change that still waits.
-- At the end three repairs of 3120: a move takes the setup along, the last reported totals are kept
-- per region, and a region in use keeps the region that serves it.
-- Every function of `platform_api` is executable by `erp_client`; `erp_admin` gets only the three
-- that settle what one tenant waits for (`regionSyncNow`).

-- Helpers: no application role may execute them.

create function platform.region_queue_lock() returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('platform.region_pending:queue', 0));
end
$fn$;

revoke all on function platform.region_queue_lock() from public;

-- Folds marks into the queue: all marks of `p_tenants`, or with null the 20,000 oldest of everybody
-- (after a time without claims there may be very many, and every claim waits for the lock). Rows are
-- written in the order tenant, kind, region. A mark that is not committed yet stays for a later fold.
create function platform.region_queue_fold(p_tenants pg_catalog.uuid[]) returns pg_catalog.void
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  perform platform.region_queue_lock();
  with taken as materialized (
    select m.id
      from platform.region_marks m
     where p_tenants is null or m.tenant_id = any (p_tenants)
     order by m.id
     limit case when p_tenants is null then 20000 end
     for update skip locked
  ),
  gone as (
    delete from platform.region_marks m
     using taken t
     where m.id = t.id
    returning m.tenant_id, m.kind, m.region, m.marked_at
  )
  insert into platform.region_pending as p
         (tenant_id, kind, region, marked_at, first_marked_at, next_at)
  select g.tenant_id, g.kind, g.region, max(g.marked_at), min(g.marked_at), now()
    from gone g
   group by g.tenant_id, g.kind, g.region
   order by g.tenant_id, g.kind, g.region
  on conflict (tenant_id, kind, region) do update
     set marked_at = greatest(excluded.marked_at,
                              p.marked_at + '1 microsecond'::pg_catalog.interval),
         first_marked_at = case when p.round then excluded.first_marked_at
                                else least(p.first_marked_at, excluded.first_marked_at) end,
         round = false,
         next_at = now();
end
$fn$;

revoke all on function platform.region_queue_fold(pg_catalog.uuid[]) from public;

-- Claiming --------------------------------------------------------------------------------------

-- What is due, for 30 seconds (from now, not from the begin of a transaction that may have waited for
-- the lock): changes before the round, rows without a failure before rows that failed, then by kind,
-- then the one that waits longest. A region refuses members of a tenant it does not know yet, so the
-- tenant goes before them.
create function platform_api.region_pending_claim(p_limit pg_catalog.int4)
returns table (
  tenant_id pg_catalog.uuid,
  kind pg_catalog.text,
  region pg_catalog.text,
  marked_at pg_catalog.timestamptz,
  attempts pg_catalog.int4
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_kinds pg_catalog.text[] := '{removed,revocations,databases,tenant,members,sessions}';
begin
  if p_limit is null or p_limit < 1 or p_limit > 200 then
    raise exception 'INVALID_LIMIT';
  end if;
  perform platform.region_queue_fold(null);
  return query
  with due as materialized (
    select p.tenant_id as t, p.kind as k, p.region as r
      from platform.region_pending p
     where p.next_at <= now()
     order by p.round, p.attempts > 0, array_position(v_kinds, p.kind), p.first_marked_at,
              p.tenant_id, p.region
     limit p_limit
     for update skip locked
  ),
  claimed as (
    update platform.region_pending q
       set next_at = clock_timestamp() + '30 seconds'::pg_catalog.interval
      from due d
     where q.tenant_id = d.t and q.kind = d.k and q.region = d.r
    returning q.*
  )
  select c.tenant_id, c.kind, c.region, c.marked_at, c.attempts
    from claimed c
   order by c.round, c.attempts > 0, array_position(v_kinds, c.kind), c.first_marked_at,
            c.tenant_id, c.region;
end
$fn$;

-- What waits for one tenant, in the order of the queue, whoever holds a lease on it and however long
-- its back-off still runs. It names the region also when the tenant is deleted. `databases` is the
-- row of the region that serves the tenant; its tenant is the nil uuid.
create function platform_api.region_pending_claim_tenant(
  p_tenant_id pg_catalog.uuid,
  p_kinds pg_catalog.text[]
) returns table (
  tenant_id pg_catalog.uuid,
  kind pg_catalog.text,
  region pg_catalog.text,
  marked_at pg_catalog.timestamptz,
  attempts pg_catalog.int4
)
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_kinds pg_catalog.text[] := '{removed,revocations,databases,tenant,members,sessions}';
  v_nobody pg_catalog.uuid := '00000000-0000-0000-0000-000000000000';
  v_serving pg_catalog.text;
begin
  perform platform.region_queue_fold(
    case when 'databases' = any (p_kinds) then array[p_tenant_id, v_nobody]
         else array[p_tenant_id] end);
  select platform.serving_region(t.region) into v_serving
    from platform.tenants t where t.id = p_tenant_id;
  return query
  with due as materialized (
    select p.tenant_id as t, p.kind as k, p.region as r
      from platform.region_pending p
     where p.kind = any (p_kinds)
       and ((p.tenant_id = p_tenant_id and p.kind <> 'databases')
            or (p.tenant_id = v_nobody and p.kind = 'databases' and p.region = v_serving))
     order by p.tenant_id, p.kind, p.region
     for update
  ),
  claimed as (
    update platform.region_pending q
       set next_at = clock_timestamp() + '30 seconds'::pg_catalog.interval
      from due d
     where q.tenant_id = d.t and q.kind = d.k and q.region = d.r
    returning q.*
  )
  select c.tenant_id, c.kind, c.region, c.marked_at, c.attempts
    from claimed c
   order by array_position(v_kinds, c.kind), c.first_marked_at, c.region;
end
$fn$;

-- Settling --------------------------------------------------------------------------------------

-- After a delivery. True: nothing of it waits any more. False: the row was marked again since it was
-- claimed, or sessions that ended are still to be told; it is due at once, as a row that never failed.
-- Of `revocations` go exactly the ids that were sent. Null ids: the body was `removed`, which ends
-- every session of the tenant there, so they all go, unless the region serves the tenant (again).
-- A revocation another transaction holds (the tenant is being deleted) is left: nobody waits here.
create function platform_api.region_pending_done(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_region pg_catalog.text,
  p_marked_at pg_catalog.timestamptz,
  p_ids pg_catalog.uuid[]
) returns pg_catalog.bool
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_marked_at pg_catalog.timestamptz;
  v_waits pg_catalog.bool;
  v_oldest pg_catalog.timestamptz;
begin
  select p.marked_at into v_marked_at
    from platform.region_pending p
   where p.tenant_id = p_tenant_id and p.kind = p_kind and p.region = p_region
     for update;
  v_waits := found;
  if p_kind = 'revocations' then
    if p_ids is not null or not exists (
      select 1 from platform.tenants t
       where t.id = p_tenant_id and platform.serving_region(t.region) = p_region)
    then
      with sent as materialized (
        select r.session_id as id
          from platform.region_revocations r
         where r.tenant_id = p_tenant_id and r.region = p_region
           and (p_ids is null or r.session_id = any (p_ids))
         for update skip locked
      )
      delete from platform.region_revocations r
       using sent s
       where r.tenant_id = p_tenant_id and r.session_id = s.id;
    end if;
    select min(r.revoked_at) into v_oldest
      from platform.region_revocations r
     where r.tenant_id = p_tenant_id and r.region = p_region;
  end if;
  if v_oldest is null and (not v_waits or v_marked_at = p_marked_at) then
    delete from platform.region_pending p
     where p.tenant_id = p_tenant_id and p.kind = p_kind and p.region = p_region;
    return true;
  end if;
  update platform.region_pending p
     set first_marked_at = least(p.marked_at, v_oldest), attempts = 0, last_error = null,
         next_at = now()
   where p.tenant_id = p_tenant_id and p.kind = p_kind and p.region = p_region;
  return false;
end
$fn$;

-- After a delivery that failed: again after 1, 2, 4 … and at most 300 seconds. Only a code is kept;
-- anything else, such as the text of an answer, becomes `unknown`.
create function platform_api.region_pending_failed(
  p_tenant_id pg_catalog.uuid,
  p_kind pg_catalog.text,
  p_region pg_catalog.text,
  p_code pg_catalog.text
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  update platform.region_pending p
     set attempts = p.attempts + 1,
         next_at = now()
           + least(2 ^ least(p.attempts, 9), 300) * '1 second'::pg_catalog.interval,
         last_error = case when p_code ~ '^[a-z0-9_]{1,60}$' then p_code else 'unknown' end
   where p.tenant_id = p_tenant_id and p.kind = p_kind and p.region = p_region;
end
$fn$;

-- The state of the queue --------------------------------------------------------------------------

-- How many whole seconds the oldest row waits, 0 when none does: of the changes, of the round, and of
-- the changes that never failed; and how many rows of the round were not tried yet. A mark that is not
-- folded yet counts as the row it will be.
create function platform_api.region_pending_oldest()
returns table (
  change_s pg_catalog.int4,
  round_s pg_catalog.int4,
  untried_change_s pg_catalog.int4,
  untried_round pg_catalog.int4
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_now pg_catalog.timestamptz := clock_timestamp();
begin
  return query
  with w as (
    select p.first_marked_at as since, p.round as of_round, p.attempts > 0 as failed
      from platform.region_pending p
    union all
    select m.marked_at, false,
           exists (select 1 from platform.region_pending p
                    where p.tenant_id = m.tenant_id and p.kind = m.kind and p.region = m.region
                      and p.attempts > 0)
      from platform.region_marks m
  ),
  o as (
    select min(w.since) filter (where not w.of_round) as change,
           min(w.since) filter (where w.of_round) as of_round,
           min(w.since) filter (where not w.of_round and not w.failed) as untried,
           count(*) filter (where w.of_round and not w.failed) as untried_round
      from w
  )
  select greatest(floor(extract(epoch from v_now - coalesce(o.change, v_now))), 0)::pg_catalog.int4,
         greatest(floor(extract(epoch from v_now - coalesce(o.of_round, v_now))), 0)::pg_catalog.int4,
         greatest(floor(extract(epoch from v_now - coalesce(o.untried, v_now))), 0)::pg_catalog.int4,
         o.untried_round::pg_catalog.int4
    from o;
end
$fn$;

-- One page of the round: everything a region keeps of the next `p_limit` tenants after `p_after` that
-- a region other than the control plane's serves, or that `p_region` does. The first page also marks
-- the databases of each such region. What waits already is not touched. Answers the tenants' ids.
create function platform_api.region_reconcile_mark(
  p_after pg_catalog.uuid,
  p_limit pg_catalog.int4,
  p_region pg_catalog.text default null
) returns setof pg_catalog.uuid
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_nobody pg_catalog.uuid := '00000000-0000-0000-0000-000000000000';
  v_now pg_catalog.timestamptz;
  v_ids pg_catalog.uuid[];
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'INVALID_LIMIT';
  end if;
  perform platform.region_queue_lock();
  v_now := clock_timestamp();
  select array_agg(x.id order by x.id) into v_ids
    from (select t.id
            from platform.tenants t
           where (t.region < 'eu' or t.region > 'eu')
             and (p_after is null or t.id > p_after)
             and platform.serving_region(t.region) <> 'eu'
             and (p_region is null or platform.serving_region(t.region) = p_region)
           order by t.id
           limit p_limit) x;
  insert into platform.region_pending
         (tenant_id, kind, region, marked_at, first_marked_at, round, next_at)
  select n.id, n.kind, n.region, v_now, v_now, true, now()
    from (select t.id, k.kind, platform.serving_region(t.region) as region
            from platform.tenants t
           cross join (values ('tenant'), ('members'), ('sessions')) k (kind)
           where t.id = any (v_ids)
          union all
          select v_nobody, 'databases', r.id
            from platform.regions r
           where p_after is null
             and r.serving_region = r.id and r.id <> 'eu'
             and (p_region is null or r.id = p_region)) n
   order by n.id, n.kind, n.region
  on conflict (tenant_id, kind, region) do nothing;
  return query select u.id from unnest(v_ids) u (id) order by u.id;
end
$fn$;

-- The default rights of schema `platform_api` (0001) give erp_admin every new function.
revoke all on function platform_api.region_pending_claim(pg_catalog.int4) from public, erp_admin;
revoke all on function platform_api.region_pending_claim_tenant(pg_catalog.uuid, pg_catalog.text[])
  from public;
revoke all on function platform_api.region_pending_done(pg_catalog.uuid, pg_catalog.text,
  pg_catalog.text, pg_catalog.timestamptz, pg_catalog.uuid[]) from public;
revoke all on function platform_api.region_pending_failed(pg_catalog.uuid, pg_catalog.text,
  pg_catalog.text, pg_catalog.text) from public;
revoke all on function platform_api.region_pending_oldest() from public, erp_admin;
revoke all on function platform_api.region_reconcile_mark(pg_catalog.uuid, pg_catalog.int4,
  pg_catalog.text) from public, erp_admin;

grant execute on function platform_api.region_pending_claim(pg_catalog.int4) to erp_client;
grant execute on function platform_api.region_pending_claim_tenant(pg_catalog.uuid, pg_catalog.text[])
  to erp_client, erp_admin;
grant execute on function platform_api.region_pending_done(pg_catalog.uuid, pg_catalog.text,
  pg_catalog.text, pg_catalog.timestamptz, pg_catalog.uuid[]) to erp_client, erp_admin;
grant execute on function platform_api.region_pending_failed(pg_catalog.uuid, pg_catalog.text,
  pg_catalog.text, pg_catalog.text) to erp_client, erp_admin;
grant execute on function platform_api.region_pending_oldest() to erp_client;
grant execute on function platform_api.region_reconcile_mark(pg_catalog.uuid, pg_catalog.int4,
  pg_catalog.text) to erp_client;

-- Repairs of 3120 ---------------------------------------------------------------------------------

-- As in 3120, and a tenant that moves to another serving region takes its setup along; the control
-- plane makes its own tenants without one. Its rows of `region_revocations` stay for the old region
-- until `region_pending_done` takes them: a session ended just before the move would else live on
-- there when the tenant comes back before the delivery.
create or replace function platform_api.region_mark_tenants() returns pg_catalog.trigger
language plpgsql
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_old pg_catalog.text;
  v_new pg_catalog.text;
begin
  if tg_op = 'DELETE' then
    delete from platform.region_setups s where s.tenant_id = old.id;
    delete from platform.region_usage_seen u where u.tenant_id = old.id;
    delete from platform.region_revocations r where r.tenant_id = old.id;
    perform platform.region_mark(old.id, 'removed', platform.serving_region(old.region));
    return null;
  end if;
  v_new := platform.serving_region(new.region);
  if tg_op = 'UPDATE' then
    v_old := platform.serving_region(old.region);
    if v_old <> v_new then
      if v_new = 'eu' then
        delete from platform.region_setups s where s.tenant_id = new.id;
      else
        update platform.region_setups s set region = v_new where s.tenant_id = new.id;
      end if;
      perform platform.region_mark(new.id, 'removed', v_old);
      perform platform.region_mark(new.id, 'members', v_new);
      perform platform.region_mark(new.id, 'sessions', v_new);
    end if;
  end if;
  perform platform.region_mark(new.id, 'tenant', v_new);
  return null;
end
$fn$;

revoke all on function platform_api.region_mark_tenants() from public, erp_admin;

-- Each region counts its own total: after a move the day neither falls nor counts twice. The table
-- is empty, nothing writes it yet.
alter table platform.region_usage_seen
  add column region text not null default '',
  drop constraint region_usage_seen_pkey,
  add primary key (tenant_id, region, day, metric);

-- Nobody would tell the region that served until now that its tenants are gone.
create function platform.regions_serving_fixed() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if new.serving_region is distinct from old.serving_region
     and (exists (select 1 from platform.tenants t where t.region = old.id)
          or exists (select 1 from platform.databases d where d.region = old.id)) then
    raise exception 'REGION_IN_USE';
  end if;
  return new;
end
$fn$;

revoke all on function platform.regions_serving_fixed() from public;

create trigger regions_serving_fixed
  before update of serving_region on platform.regions
  for each row execute function platform.regions_serving_fixed();
