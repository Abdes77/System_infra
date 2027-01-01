-- A database that an open move names is not removed (finding TS6B-F45, track TS6D; docs/design/
-- part-30.md 2.13 and 2.21). `databases_state_guard` (3002, 3012, 3016) looks at `platform.tenants`
-- alone, and two databases hold rows of a tenant that it does not name there: the target, until the
-- switch, and after it the source, which keeps the old copy until the move is cleaned. `pnpm
-- db:create --remove` drops a `retired` database and lets rows of a tenant that moved away go with it.
-- So the move ends first: it is cleaned, or given up (`pnpm db:move abort`).
--
-- `preparing` is refused as well: that state says that nobody has used the database yet. `draining` is
-- free, as it is while tenants live there, and so is `disabled`: a database that is lost, or that
-- somebody else can reach, has to leave the work at once, for commands over all databases refuse to
-- start while one of them cannot be reached (`migratorDatabaseIds`). Nothing is removed by it, for a
-- `disabled` database does not become `retired` either, and a move fills only an `active` one.
--
-- A function of its own, so that the guard of 3016 stays as it is; the trigger comes after that one by
-- its name, and a database with tenants still answers DATABASE_IN_USE.
--
-- Of a move that is scheduled at the same moment: both lock the row of the database
-- (`scheduleTenantMove` for share), so the second one sees what the first has written.
create function platform.databases_state_move_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if new.state in ('retired', 'preparing') and new.state <> old.state
     and exists (select 1 from platform.tenant_moves m
                  where m.state not in ('done', 'aborted', 'failed')
                    and new.id in (m.from_database_id, m.to_database_id)) then
    raise exception 'DATABASE_IN_MOVE';
  end if;
  return new;
end
$fn$;

revoke all on function platform.databases_state_move_guard() from public;

create trigger databases_state_move_guard
  before update of state on platform.databases
  for each row execute function platform.databases_state_move_guard();
