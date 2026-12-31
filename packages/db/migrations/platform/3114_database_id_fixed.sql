-- The rest of finding F6 of the security review of track TS7B (review of step TS7BS17). 3111 fixes
-- the region of a row and 3113 takes the DELETE from the staff's role, but a row could still give
-- its id away: with `id` updated to another one, the old id could be registered again in another
-- region, while a process remembers the region of an id without an expiry. The id of a database
-- never changes; setting the same one passes. Invoker, as `platform.databases_region_fixed`.
create function platform.databases_id_fixed() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if new.id is distinct from old.id then
    raise exception 'DATABASE_ID_FIXED';
  end if;
  return new;
end
$fn$;

revoke all on function platform.databases_id_fixed() from public;

create trigger databases_id_fixed
  before update of id on platform.databases
  for each row execute function platform.databases_id_fixed();
