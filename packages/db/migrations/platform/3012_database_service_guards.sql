-- The two guards of `platform.databases` that hold whatever path writes the row (security review of
-- track TS6B, findings F2, F5 and F27; step TS6BS14). `pg_temp` is last on the path of each function
-- and every type is named with its schema, as in 3002. The two guards run as who writes the row.

-- The guard of 3002 with two rules more:
--  * `preparing` is refused as well while a tenant row of any status points at the database. Such a
--    row counts as a database that is not made yet: a release without its credential leaves it out,
--    and owner work passes it over, while its tenants are served all the same.
--  * a database whose removal has begun (`removing` in `provider_ref`) stays `retired`: the removal
--    goes on with the drop without looking inside it again. The old row counts, so the mark cannot go
--    in the same statement. The end of the removal sets no state.
-- A database that was `preparing` or `retired` has to pass the gate again, so its row in
-- `platform.database_checks` goes. erp_admin may not delete there; what it brings to one of the two
-- states cannot come back into service from there without the owner's command (below).
create or replace function platform.databases_state_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if new.state <> 'retired' and old.provider_ref ? 'removing' then
    raise exception 'DATABASE_REMOVING';
  end if;
  if new.state in ('disabled', 'retired', 'preparing')
     and exists (select 1 from platform.tenants t where t.database_id = new.id) then
    raise exception 'DATABASE_IN_USE';
  end if;
  if new.state <> old.state
     and (new.state in ('preparing', 'retired') or old.state in ('preparing', 'retired'))
     and pg_catalog.has_table_privilege(current_user, 'platform.database_checks', 'DELETE') then
    delete from platform.database_checks c where c.database_id = new.id;
  end if;
  return new;
end
$fn$;

-- Into service, for everybody but the owner of the table: `active` from any other state, `draining`
-- from a state that is not in use, `accepts_new` from false to true, and a new row that starts with
-- any of them, as the defaults of the columns do. Each needs a row in `platform.database_checks`,
-- and none is taken from `preparing` or `retired`. The owner's command is the gate itself, and it
-- writes that row after its update. Nothing stops SQL typed by hand as the migrator, which owns the
-- trigger too.
create function platform.databases_service_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  -- Of a new row `old` is null.
  if ((new.state = 'active' and old.state is distinct from 'active')
      or (new.state = 'draining' and coalesce(old.state, '') not in ('active', 'draining'))
      or (new.accepts_new and old.accepts_new is not true))
     and not pg_catalog.pg_has_role(
       current_user,
       (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid),
       'MEMBER')
     and (coalesce(old.state, 'preparing') in ('preparing', 'retired')
          or not exists (select 1 from platform.database_checks c where c.database_id = new.id)) then
    raise exception 'DATABASE_NOT_CHECKED';
  end if;
  return new;
end
$fn$;

revoke all on function platform.databases_service_guard() from public;

create trigger databases_service_guard
  before insert or update of state, accepts_new on platform.databases
  for each row execute function platform.databases_service_guard();
