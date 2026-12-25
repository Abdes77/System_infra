-- A passed gate ends with `preparing` and `retired` whoever sets the state (review of step TS6BS14,
-- finding F5 of the security review of track TS6B). `platform.databases_state_guard` (3012) deletes
-- the row of `platform.database_checks` only for a role that may delete there, so SQL run as
-- erp_admin kept it: `retired`, then `disabled`, then `active` brought the database back without the
-- gate, also one the operator had removed at its host in between.
--
-- So the guard of 3012 with one rule more: a database in `preparing` or `retired` that still has
-- that row was set there by a role that could not end it, and only the owner's command takes it out
-- again, which ends it. A creation that staff give up has no such row and goes to `disabled` as
-- before. No function of schema `platform` runs as its owner, so this one does not either.
create or replace function platform.databases_service_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if pg_catalog.pg_has_role(
       current_user,
       (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid),
       'MEMBER') then
    return new;
  end if;
  -- Of a new row `old` is null.
  if ((new.state = 'active' and old.state is distinct from 'active')
      or (new.state = 'draining' and coalesce(old.state, '') not in ('active', 'draining'))
      or (new.accepts_new and old.accepts_new is not true))
     and (coalesce(old.state, 'preparing') in ('preparing', 'retired')
          or not exists (select 1 from platform.database_checks c where c.database_id = new.id)) then
    raise exception 'DATABASE_NOT_CHECKED';
  end if;
  if old.state in ('preparing', 'retired') and new.state not in ('preparing', 'retired')
     and exists (select 1 from platform.database_checks c where c.database_id = new.id) then
    raise exception 'DATABASE_NOT_CHECKED';
  end if;
  return new;
end
$fn$;
