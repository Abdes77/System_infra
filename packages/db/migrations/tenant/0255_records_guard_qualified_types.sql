-- Hardens the guard of the old record tables (0250, track T02B) against the caller's temporary
-- schema, by the rules track TSEC1 set for every function that sets a search_path (0090,
-- packages/db/test/security/definer-rules.ts): the path is `pg_catalog, pg_temp` (pg_temp named
-- last is searched last) and every type name in the declarations and casts is written with its
-- schema. The trigger runs inside `tenant_fn.purge_tenant` (security definer, as erp_migrator),
-- so an unqualified `::uuid` there could run a cast a caller planted in its temporary schema.
-- Its behaviour is unchanged; `create or replace` keeps the owner and the triggers.
create or replace function tenant_fn.records_legacy_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  current_tenant pg_catalog.uuid :=
    nullif(current_setting('app.tenant_id', true), '')::pg_catalog.uuid;
  state pg_catalog.text;
  changed pg_catalog.text;
begin
  if tg_op = 'DELETE' then
    if not exists (select from old_rows) then
      return null;
    end if;
  elsif not exists (select from new_rows) then
    return null;
  end if;
  state := coalesce(
    (select s.value from tenant.storage_state s where s.tenant_id = current_tenant and s.key = 'records'),
    (select d.value from storage.defaults d where d.key = 'records'));
  if state = 'legacy' then
    return null;
  elsif state = 'copying' then
    changed := case tg_op
      when 'INSERT' then format('select r.%1$I as id from new_rows r', tg_argv[0])
      when 'DELETE' then format('select r.%1$I as id from old_rows r', tg_argv[0])
      else format('select r.%1$I as id from old_rows r union select r.%1$I from new_rows r',
                  tg_argv[0])
    end;
    execute 'insert into tenant.records_copy_dirty (tenant_id, id) select $1, c.id from ('
      || changed || ') c'
      using current_tenant;
    return null;
  elsif state = 'split' then
    if current_user <> 'erp_migrator' then
      raise exception 'records of this tenant moved to the split table';
    end if;
    return null;
  end if;
  raise exception 'unknown record storage state %', coalesce(state, '(none)');
end
$fn$;
