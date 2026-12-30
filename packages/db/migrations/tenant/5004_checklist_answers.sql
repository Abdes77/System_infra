-- The answers of a checklist (docs/design/part-50.md sections 4 and 6.2, track TPREP1): one row per
-- item that has one. `state` is that of a check, or `not_applicable`; every other kind has a value.
-- `rival` is the other answer while two people disagree, with who and when. An answer is given by a
-- person or through a link, never both.
--
-- `version` is no counter of its own: a save raises `checklists.version`, and an answer that is new
-- or changed takes that number. A restore raises `checklists.version` above every number the company
-- ever had there, so an answer given after the restore never gets a number an old device can hold,
-- also where the answer's row is gone. For that reason the column has no default: whoever writes an
-- answer names the number of its checklist, and a 1 of nobody's making would be an old number again.
create table tenant.checklist_answers (
  tenant_id uuid not null,
  checklist_id uuid not null,
  item_key text not null,
  state text,
  value jsonb,
  note text,
  answered_by uuid,
  link_id uuid,
  answered_at timestamptz not null,
  rival jsonb,
  version int not null,
  primary key (tenant_id, checklist_id, item_key),
  constraint checklist_answers_checklist_fkey
    foreign key (tenant_id, checklist_id) references tenant.checklists (tenant_id, id),
  constraint checklist_answers_item_key_check check (item_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint checklist_answers_state_check
    check (state in ('ok', 'remark', 'fail', 'not_applicable')),
  -- No JSON null: a restore reads it back as no value.
  constraint checklist_answers_value_check check (jsonb_typeof(value) <> 'null'),
  constraint checklist_answers_value_size check (octet_length(value::text) <= 32768),
  constraint checklist_answers_note_len check (char_length(note) <= 2000),
  constraint checklist_answers_by_check check (answered_by is null or link_id is null),
  constraint checklist_answers_rival_object check (jsonb_typeof(rival) = 'object'),
  constraint checklist_answers_rival_size check (octet_length(rival::text) <= 65536),
  constraint checklist_answers_version_min check (version >= 1)
);
select tenant_fn.protect('tenant.checklist_answers');

-- The guard of what belongs to a checklist: its answers, its photos (5005) and its earlier answers
-- (5006). While the checklist is locked no such row is added, changed or removed, but for:
--   - the owner (`erp_migrator`), as in 5001;
--   - a removal (`erp.checklist_removal` = `on`, see 5002): it lets rows go, nothing else;
--   - `small_file_id` of a photo, once from null to a value, and nothing else with it;
--   - the version raise of a tenant restore, as `erp_admin`: `version` goes up, nothing else with it.
--
-- The lock, and why it holds for two transactions at once. The trigger reads the checklist's row
-- `for no key update`. That is the lock an update of `locked_at` takes itself, so the two wait for
-- each other: either the save commits first and the lock closes over its answer, or the lock commits
-- first and the waiting save reads the row anew, finds `locked_at` and is refused. Under REPEATABLE
-- READ the waiting save fails instead, which is as good. Not `for key share`, which an update of
-- `locked_at` does not wait for (it is what the foreign key takes), and not `for share`: two saves
-- would both get it and then wait for each other when each raises `checklists.version`.
-- Whoever writes takes the checklist's row before its answers, photos and history (`for update`, or
-- the raise of its version); the trigger then waits for nobody. `erp_client` holds no USAGE on
-- schema tenant_fn, so nothing here can be a helper function.
create function tenant_fn.checklist_part_guard() returns pg_catalog.trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_tenant pg_catalog.uuid;
  v_parents pg_catalog.uuid[];
  v_old pg_catalog.jsonb;
  v_new pg_catalog.jsonb;
  v_locked_at pg_catalog.timestamptz;
  v_found pg_catalog.int4 := 0;
  v_locked pg_catalog.bool := false;
begin
  if current_user = 'erp_migrator' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    -- A row of another tenant than the current one: row security refuses it after the trigger.
    if new.tenant_id is distinct from
       nullif(current_setting('app.tenant_id', true), '')::pg_catalog.uuid then
      return new;
    end if;
    v_tenant := new.tenant_id;
    v_parents := array[new.checklist_id];
  elsif tg_op = 'DELETE' then
    if coalesce(current_setting('erp.checklist_removal', true), '') = 'on' then
      return old;
    end if;
    v_tenant := old.tenant_id;
    v_parents := array[old.checklist_id];
  else
    if new.tenant_id is distinct from old.tenant_id then
      raise exception 'a row of % stays with its tenant', tg_table_name using errcode = '42501';
    end if;
    -- A column the table does not have is SQL null here, and the condition does not hold.
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    if v_old -> 'small_file_id' = 'null' and v_new -> 'small_file_id' <> 'null'
       and (v_new - 'small_file_id')::pg_catalog.text
           = (v_old - 'small_file_id')::pg_catalog.text then
      return new;
    end if;
    if current_user = 'erp_admin' and v_new -> 'version' > v_old -> 'version'
       and (v_new - 'version')::pg_catalog.text = (v_old - 'version')::pg_catalog.text then
      return new;
    end if;
    v_tenant := old.tenant_id;
    v_parents := array[old.checklist_id];
    if new.checklist_id <> old.checklist_id then
      v_parents := v_parents || new.checklist_id;
    end if;
  end if;
  for v_locked_at in
    select c.locked_at from tenant.checklists c
     where c.tenant_id = v_tenant and c.id = any (v_parents)
     order by c.id
       for no key update
  loop
    v_found := v_found + 1;
    v_locked := v_locked or v_locked_at is not null;
  end loop;
  -- A checklist that is not found is refused too: a statement that changes the setting
  -- `app.tenant_id` while it runs hides the checklist from this query.
  if v_found <> cardinality(v_parents) then
    raise exception 'CHECKLIST_MISSING' using errcode = '23503';
  end if;
  if v_locked then
    raise exception 'CHECKLIST_LOCKED';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end
$fn$;
create trigger checklist_answers_guard
  before insert or update or delete on tenant.checklist_answers
  for each row execute function tenant_fn.checklist_part_guard();
