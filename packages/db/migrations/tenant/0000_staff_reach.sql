-- The record of which login role does the background work of the staff side in this tenant database
-- (track T12H, docs/DECISIONS.md, T12HS01b).
--
-- State A: the rights of erp_admin are the truth. State B: erp_ops holds them and `rights` is the
-- truth. A database without this record has no state. Nothing else decides one: a default privilege
-- that another role planted is reported, never followed.
--
-- The first file by name, because a later file of any number may ask `staff_reach.staff_role()`
-- whom to grant to; a database migrated earlier gets it at its next run, as every file that is not
-- recorded. So nothing here needs what a later file makes: schema `tenant_fn` and the default
-- privileges of 0001 do not exist yet on a fresh database, and every right is taken back by name.
create schema staff_reach;
revoke all on schema staff_reach from public, erp_client, erp_admin;
grant usage on schema staff_reach to erp_admin;

-- One row, read and written by erp_migrator alone. No tenant data and no tenant_id. Each side of a
-- standby pair keeps its own (STANDBY_SKIP of tools/standby/tables.mjs).
create table staff_reach.record (
  id smallint primary key default 1 check (id = 1),
  state text not null default 'A' check (state in ('A', 'B')),
  since timestamptz not null default now(),
  -- State B only: every right erp_ops must hold here, and the oid the role had when they were given.
  rights jsonb,
  ops_oid oid,
  -- The id of this database (hosting.settings, which does not exist yet); null until it is noted.
  database_id text,
  constraint record_state_b_check check (state = 'A' or (rights is not null and ops_oid is not null))
);
revoke all on staff_reach.record from public, erp_client, erp_admin;
insert into staff_reach.record default values;

-- What erp_admin may know of the record: the state, since when, and which database this is. Not the
-- list of rights, nor the oid.
create function staff_reach.state()
returns table (
  state pg_catalog.text,
  since pg_catalog.timestamptz,
  database_id pg_catalog.text
)
language sql
stable
security definer
set search_path = pg_catalog, staff_reach, pg_temp
as $fn$
  select r.state, r.since, r.database_id from staff_reach.record r
$fn$;

-- The role a migration grants to and narrows: `format('grant ... to %I', staff_reach.staff_role())`.
-- For erp_migrator, who runs the migrations; it runs with the caller's rights. Without the row it
-- fails: a null would leave a grant out or give it to nobody.
create function staff_reach.staff_role()
returns pg_catalog.name
language plpgsql
stable
set search_path = pg_catalog, staff_reach, pg_temp
as $fn$
declare
  v_state pg_catalog.text;
begin
  select r.state into v_state from staff_reach.record r;
  if v_state is null then
    raise exception 'STAFF_REACH_NO_RECORD';
  end if;
  if v_state = 'B' then
    return 'erp_ops';
  end if;
  return 'erp_admin';
end
$fn$;

revoke all on function staff_reach.state() from public, erp_client, erp_admin;
revoke all on function staff_reach.staff_role() from public, erp_client, erp_admin;
grant execute on function staff_reach.state() to erp_admin;
