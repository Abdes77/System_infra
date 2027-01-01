-- A database that is lost for good while a move of a tenant names it (finding TS6D-F5, track TS6D;
-- docs/design/part-30.md 2.21). `pnpm db:move end-lost` ends such a move on the operator's word and
-- empties nothing: the database cannot be reached. It may still hold rows of the tenant, and the
-- hosting row that says `active` there, when it was lost in the middle of the switch. So the same
-- command writes `lost_at` here first, and from then on the database does not come back into service,
-- whoever writes and whatever it answers one day: it stays `disabled`, or becomes `retired`, which a
-- removal needs. `tenants_route_guard` (3002) sends a tenant to an `active` database only, so no
-- workspace is ever served from it again.
--
-- Null: not lost. Only the migrator writes it: 3013 left erp_admin the columns it names, and this one is
-- not among them.
alter table platform.databases
  add column lost_at timestamptz;

-- A function of its own, so that the guards of 3016 and 3032 stay as they are. Its trigger comes before
-- theirs, and before the one of 3012, by its name: what is wanted of a lost database is refused for that
-- reason, for every role. The old row counts, so the note cannot go in the same statement.
create function platform.databases_lost_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if old.lost_at is null then
    -- A database that is in use, or that nobody has taken out of the work yet, is not given up.
    if new.lost_at is not null and (old.state <> 'disabled' or new.state <> 'disabled') then
      raise exception 'DATABASE_NOT_DISABLED';
    end if;
    return new;
  end if;
  if new.lost_at is distinct from old.lost_at
     or (new.state <> old.state and new.state <> 'retired')
     or (new.accepts_new and not old.accepts_new) then
    raise exception 'DATABASE_LOST';
  end if;
  return new;
end
$fn$;

revoke all on function platform.databases_lost_guard() from public;

create trigger databases_lost_guard
  before update on platform.databases
  for each row execute function platform.databases_lost_guard();
