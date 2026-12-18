-- Which tenants this database serves, and the check every app-role transaction passes first
-- (docs/design/part-30.md 2.4 and 3.2; track TS6A, step TS6AS05; docs/contracts/tenancy.md §1.4).
--
-- hosting.settings holds the database's own id (`database_id`), written by the migration runner
-- (TS6AS05a). hosting.tenants holds one row per tenant this database serves or served: `active`,
-- `read_only` (the window of a move: writes refused), `incoming` (a move is filling it),
-- `moved` (left for `moved_to`) and `restored` (a restored copy, TS6E). A tenant without a row is
-- served for reads and becomes `active` at its first write once the own id is known (the lazy
-- rule of 2.4).
--
-- The schema is outside `tenant` on purpose: tenant_fn.purge_tenant and the batch purge empty
-- schema `tenant` only, so a `moved` row outlives the purge of the old copy and still refuses a
-- stale route. hosting.tenants is protected all the same (forced row-level security, the policy
-- `tenant_isolation`): the owner is bound too, so `enter` sees and inserts only the row of the
-- tenant it set itself.
--
-- The app roles hold `USAGE` on the schema and `EXECUTE` on `enter`, nothing on the tables and
-- nothing on `set_state` (used by the move and restore tools as the owner). Errors are
-- `raise exception '<CODE>'`: SQLSTATE P0001 with the code as the whole message, as in
-- platform_api. Both functions set `search_path = pg_catalog, hosting, pg_temp` and write every
-- type with its schema (docs/HOWTO.md, "How to add a definer function"); neither runs dynamic SQL.

create schema hosting;
grant usage on schema hosting to erp_client, erp_admin;

create table hosting.settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table hosting.tenants (
  tenant_id uuid primary key,
  state text not null,
  moved_to text,
  changed_at timestamptz not null default now(),
  constraint hosting_tenants_state_check
    check (state in ('active', 'read_only', 'incoming', 'moved', 'restored')),
  constraint hosting_tenants_moved_check check ((state = 'moved') = (moved_to is not null))
);
select tenant_fn.protect('hosting.tenants');

-- No default privilege reaches schema hosting (0001's cover schema tenant); revoked all the same.
revoke all on hosting.settings from public, erp_client, erp_admin;
revoke all on hosting.tenants from public, erp_client, erp_admin;

-- Sets `app.tenant_id` to p_tenant_id for the transaction, then, in this order:
--   1. DATABASE_MISMATCH (detail: the own id) when the own id is known and is not p_database_id,
--      before any row of hosting.tenants is read;
--   2. for a write, the shared transaction lock of the tenant, which a move takes exclusively
--      before it flips the state, so a write that began before the flip ends before the flip;
--   3. the tenant's row, read by a statement after the lock (so it sees a state committed while
--      the write waited): none: a write inserts `active` when the own id is known, a read does
--      nothing; `active`: nothing; `read_only`: TENANT_MOVING for a write; `incoming`,
--      `restored`: TENANT_NOT_HOSTED; `moved`: TENANT_MOVED (detail: moved_to).
-- A null tenant or write flag is refused (`invalid_argument`) before anything is set.
create function hosting.enter(
  p_tenant_id pg_catalog.uuid,
  p_database_id pg_catalog.text,
  p_write pg_catalog.bool
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, hosting, pg_temp
as $fn$
declare
  v_own pg_catalog.text;
  v_state pg_catalog.text;
  v_moved_to pg_catalog.text;
begin
  if p_tenant_id is null or p_write is null then
    raise exception 'invalid_argument';
  end if;
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  select s.value into v_own from hosting.settings s where s.key = 'database_id';
  if v_own is not null and v_own is distinct from p_database_id then
    raise exception 'DATABASE_MISMATCH' using detail = v_own;
  end if;
  if p_write then
    perform pg_catalog.pg_advisory_xact_lock_shared(
      pg_catalog.hashtextextended('erp:hosting:' || p_tenant_id::pg_catalog.text, 0));
  end if;
  select t.state, t.moved_to into v_state, v_moved_to
    from hosting.tenants t
   where t.tenant_id = p_tenant_id;
  if v_state is null then
    if p_write and v_own is not null then
      insert into hosting.tenants (tenant_id, state)
      values (p_tenant_id, 'active')
      on conflict (tenant_id) do nothing;
    end if;
    return;
  end if;
  if v_state = 'active' then
    return;
  end if;
  if v_state = 'read_only' then
    if p_write then
      raise exception 'TENANT_MOVING';
    end if;
    return;
  end if;
  if v_state = 'moved' then
    raise exception 'TENANT_MOVED' using detail = v_moved_to;
  end if;
  -- `incoming`, `restored` (the check constraint allows no other state).
  raise exception 'TENANT_NOT_HOSTED';
end
$fn$;

-- Sets the tenant's row: an upsert of state and moved_to (changed_at now), so it also replaces a
-- row the lazy rule created; a null p_state deletes the row. Owner only (no grant): the move and
-- restore tools call it as erp_migrator. `app.tenant_id` is set to the tenant for the statement
-- (the forced policy binds the owner) and put back afterwards, as purge_tenant does.
create function hosting.set_state(
  p_tenant_id pg_catalog.uuid,
  p_state pg_catalog.text,
  p_moved_to pg_catalog.text
) returns pg_catalog.void
language plpgsql
security definer
set search_path = pg_catalog, hosting, pg_temp
as $fn$
declare
  v_prior pg_catalog.text := coalesce(pg_catalog.current_setting('app.tenant_id', true), '');
begin
  if p_tenant_id is null then
    raise exception 'invalid_argument';
  end if;
  perform pg_catalog.set_config('app.tenant_id', p_tenant_id::pg_catalog.text, true);
  if p_state is null then
    delete from hosting.tenants t where t.tenant_id = p_tenant_id;
  else
    insert into hosting.tenants as t (tenant_id, state, moved_to, changed_at)
    values (p_tenant_id, p_state, p_moved_to, pg_catalog.now())
    on conflict (tenant_id) do update
      set state = excluded.state, moved_to = excluded.moved_to, changed_at = pg_catalog.now();
  end if;
  perform pg_catalog.set_config('app.tenant_id', v_prior, true);
end
$fn$;

revoke all on function hosting.enter(pg_catalog.uuid, pg_catalog.text, pg_catalog.bool)
  from public;
grant execute on function hosting.enter(pg_catalog.uuid, pg_catalog.text, pg_catalog.bool)
  to erp_client, erp_admin;
revoke all on function hosting.set_state(pg_catalog.uuid, pg_catalog.text, pg_catalog.text)
  from public;
