-- Placement of a new tenant and the two guards of the registry (track TS6A, step TS6AS02,
-- docs/design/part-30.md 2.6 and 3.1). Three trigger functions, all invoker (client-functions
-- CF-1: every function of schema platform is invoker), with `pg_temp` last on their path, every
-- type schema-qualified, no dynamic SQL and no grant: they run with the rights of whoever inserts
-- or updates the row, which already holds the table verbs.
--
-- Locks. A shared database is locked `for share`: concurrent inserts on one shared database never
-- wait on each other, while a state change (an update, which takes the row `for no key update`)
-- waits for them and they for it. A dedicated database is locked `for no key update`, which does
-- not conflict with the key-share lock of the foreign key but does with itself, so two inserts on
-- one empty dedicated database serialize; the "no tenant row" check is a statement after the lock
-- and so, under READ COMMITTED, sees what the other transaction committed. A locking read
-- re-checks its conditions on the newest version of the row after a wait, so a condition read
-- together with the lock holds until the transaction ends.

-- Design 2.6: with `d` the row of `new.database_id` and `r := coalesce(new.region, d.region)`:
-- 1. `d` shared, active, accepting, in region `r`: keep;
-- 2. `d` dedicated, active, in region `r`, and no tenant row (any status) on it: keep;
-- 3. otherwise the shared, active, accepting database of region `r` with the fewest active
--    tenants, ties by id, its conditions re-checked after its lock;
-- 4. none: NO_DATABASE.
-- Sets `new.database_id` and `new.region` (a tenant's region is its database's region).
-- `draining` (and every state but `active`) counts as not accepting.
create function platform.tenants_place() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_kind pg_catalog.text;
  v_db_region pg_catalog.text;
  v_region pg_catalog.text;
  v_id pg_catalog.text;
  v_candidate pg_catalog.text;
begin
  select d.kind, d.region into v_kind, v_db_region
    from platform.databases d
   where d.id = new.database_id;
  v_region := coalesce(new.region, v_db_region);

  -- Rule 1.
  if v_kind = 'shared' then
    select d.id into v_id
      from platform.databases d
     where d.id = new.database_id
       and d.kind = 'shared'
       and d.state = 'active'
       and d.accepts_new
       and d.region = v_region
       for share;
    if v_id is not null then
      new.region := v_region;
      return new;
    end if;
  end if;

  -- Rule 2.
  if v_kind = 'dedicated' then
    select d.id into v_id
      from platform.databases d
     where d.id = new.database_id
       and d.kind = 'dedicated'
       and d.state = 'active'
       and d.region = v_region
       for no key update;
    if v_id is not null
       and not exists (select 1 from platform.tenants t where t.database_id = v_id) then
      new.region := v_region;
      return new;
    end if;
    v_id := null;
  end if;

  -- Rule 3: candidates in order; the first whose conditions still hold under its lock.
  for v_candidate in
    select d.id
      from platform.databases d
     where d.kind = 'shared'
       and d.state = 'active'
       and d.accepts_new
       and d.region = v_region
     order by (select pg_catalog.count(*)
                 from platform.tenants t
                where t.database_id = d.id and t.status = 'active'),
              d.id
  loop
    select d.id into v_id
      from platform.databases d
     where d.id = v_candidate
       and d.kind = 'shared'
       and d.state = 'active'
       and d.accepts_new
       and d.region = v_region
       for share;
    if v_id is not null then
      new.database_id := v_id;
      new.region := v_region;
      return new;
    end if;
  end loop;

  -- Rule 4.
  raise exception 'NO_DATABASE';
end
$fn$;

create trigger tenants_place
  before insert on platform.tenants
  for each row execute function platform.tenants_place();

-- A database that still serves a tenant (a tenant row of any status points at it) cannot be
-- disabled or retired. The update holds the row lock while this runs, so an insert that placed a
-- tenant on it (holding `for share` until it commits) has committed before the check reads.
create function platform.databases_state_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if new.state in ('disabled', 'retired')
     and exists (select 1 from platform.tenants t where t.database_id = new.id) then
    raise exception 'DATABASE_IN_USE';
  end if;
  return new;
end
$fn$;

create trigger databases_state_guard
  before update of state on platform.databases
  for each row execute function platform.databases_state_guard();

-- No tenant is repointed at a database that may not hold it: the target is locked (`for share`,
-- `for no key update` when dedicated) and refused when its state is not `active`
-- (DATABASE_NOT_ACTIVE) or when it is dedicated and holds another tenant (DATABASE_IN_USE). So the
-- state guard cannot be bypassed by repointing a tenant. The region is the mover's to set
-- (design 2.21: the switch writes `database_id` and `region` together).
create function platform.tenants_route_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_kind pg_catalog.text;
  v_state pg_catalog.text;
begin
  if new.database_id is not distinct from old.database_id then
    return new;
  end if;
  select d.kind into v_kind from platform.databases d where d.id = new.database_id;
  if v_kind = 'dedicated' then
    select d.kind, d.state into v_kind, v_state
      from platform.databases d
     where d.id = new.database_id
       for no key update;
  else
    select d.kind, d.state into v_kind, v_state
      from platform.databases d
     where d.id = new.database_id
       for share;
  end if;
  if v_state is distinct from 'active' then
    raise exception 'DATABASE_NOT_ACTIVE';
  end if;
  if v_kind = 'dedicated'
     and exists (select 1 from platform.tenants t
                  where t.database_id = new.database_id and t.id <> new.id) then
    raise exception 'DATABASE_IN_USE';
  end if;
  return new;
end
$fn$;

create trigger tenants_route_guard
  before update of database_id on platform.tenants
  for each row execute function platform.tenants_route_guard();
