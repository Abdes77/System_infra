-- The lasting note of a finished removal (security review of track TS6B, findings F19, F22 and F23;
-- step TS6BS14b). `pnpm db:create --remove` drops a tenant database at its host and leaves its row
-- `retired`. It writes here what `provider_ref` said of that database, the project's id among it,
-- as its last act: before, the row looked like a creation that broke off, so a second removal looked
-- for a project by its name again, and the id could be used for a second database.
--
-- Null: not removed, or the removal found nothing that was ever there. Only the migrator writes it:
-- 3013 left erp_admin the columns it names, and this one is not among them.
alter table platform.databases
  add column removed_ref jsonb
  constraint databases_removed_ref_check check (jsonb_typeof(removed_ref) = 'object');

-- The guard of 3012 with one rule more: a database that was removed stays `retired`, whoever writes.
-- The old row counts, as for `removing`, so the note cannot go in the same statement.
create or replace function platform.databases_state_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if new.state <> 'retired' and old.removed_ref is not null then
    raise exception 'DATABASE_REMOVED';
  end if;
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
