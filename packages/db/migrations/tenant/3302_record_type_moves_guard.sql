-- The guard on the shared records of a type that moves to its own table (docs/design/part-33.md 2.8,
-- 3.3; track TS10B). The database itself notes every record of a type that changes while the type is
-- copied, and refuses a write into the shared table while the type switches or once it moved,
-- whatever code path wrote it. No existing record is touched and no placement is changed.
--
-- Refusals have the form of 3301 (SQLSTATE P0001, the code as the whole message):
--   RECORD_TYPE_MOVING  the type switches or moves back: the same save succeeds a little later;
--   RECORD_TYPE_MOVED   the records of the type live in their own table: a path wrote the old one.

-- The guard, once per row of tenant.records_v2, by the placement of the row's type:
--   copying, ready     the id goes into tenant.record_type_move_dirty, in the writer's transaction;
--   switching          refused for every role, the migrator included;
--   reverting          refused for the app roles; the migrator passes, it copies back;
--   moved              refused, but for the cleaning (a delete by an app role with
--                      `erp.type_move_clean` equal to that type id), a delete by the migrator (the
--                      purge, the restore swap) and an insert or update by the migrator with
--                      `erp.type_move_restore` equal to '1' (the restore swap);
--   anything else, or no placement: nothing.
-- An update that changes the type or the id of a record leaves one record and makes another: both
-- are looked at.
--
-- A placement enters `copying` and `switching` only behind the exclusive records lock of the tenant
-- (packages/db/src/tenant-lock.ts). So every writer must hold the shared form before the state is
-- read and the number of its note is drawn; else a note drawn behind the exclusive lock, committed
-- late, would be missed. A write of an app role holds it from its prologue (tenant-db.ts); the
-- migrator (an online step, an owner function) takes it here, on the same key. It is taken in a
-- statement of its own, before the lookup: the snapshot of a statement is older than its wait for
-- a lock. A transaction that holds the exclusive form itself is not held up. When the fence and a
-- statement of the migrator wait for each other, the fence gives up (`lock_timeout`) or PostgreSQL
-- ends one of the two (40P01); the fence is tried again.
--
-- All of that holds in `read committed` only. In `repeatable read` and `serializable` every statement
-- reads the snapshot of the first one, so the lookup below would answer a state older than a wait for
-- the lock: a write would be noted behind the last copy, or go into the shared table after the type
-- switched, and nothing would say so. There the guard cannot tell and refuses the write, whatever the
-- state and for every role (`RECORD_TYPE_MOVING`, detail `isolation: <level>`). `getTenantDb` opens
-- `read committed` only, and so do the migrations, the online steps and the owner functions' callers.
--
-- It runs as the writer, under the forced row policy, and resolves nothing through the caller's
-- temporary schema (the rules of 0255).
create function tenant_fn.records_type_moves_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_migrator pg_catalog.bool := current_user = 'erp_migrator';
  v_tenant_id pg_catalog.uuid;
  v_type_id pg_catalog.uuid;
  v_id pg_catalog.uuid;
  v_state pg_catalog.text;
begin
  -- A snapshot that may be older than the placement's state (see above): never a guess.
  if pg_catalog.current_setting('transaction_isolation')
     not in ('read committed', 'read uncommitted') then
    raise exception 'RECORD_TYPE_MOVING'
      using detail = pg_catalog.format('isolation: %s',
                                       pg_catalog.current_setting('transaction_isolation'));
  end if;
  -- First the row as it was, then the row as it is; an update that keeps the type and the id is
  -- looked at once.
  for v_side in 1..2 loop
    if v_side = 1 then
      if tg_op = 'INSERT' then
        continue;
      end if;
      if tg_op = 'UPDATE' then
        if new.tenant_id = old.tenant_id and new.type_id = old.type_id and new.id = old.id then
          continue;
        end if;
      end if;
      v_tenant_id := old.tenant_id;
      v_type_id := old.type_id;
      v_id := old.id;
    else
      if tg_op = 'DELETE' then
        exit;
      end if;
      v_tenant_id := new.tenant_id;
      v_type_id := new.type_id;
      v_id := new.id;
    end if;

    if v_migrator then
      perform pg_catalog.pg_advisory_xact_lock_shared(
        pg_catalog.hashtextextended('erp.records:' || v_tenant_id::pg_catalog.text, 0));
    end if;
    select p.state into v_state
      from tenant.record_type_placements p
     where p.tenant_id = v_tenant_id and p.type_id = v_type_id;

    if v_state in ('copying', 'ready') then
      insert into tenant.record_type_move_dirty (tenant_id, type_id, id)
      values (v_tenant_id, v_type_id, v_id);
    elsif v_state = 'switching' or (v_state = 'reverting' and not v_migrator) then
      raise exception 'RECORD_TYPE_MOVING'
        using detail = pg_catalog.format('placement: %s', v_state);
    elsif v_state = 'moved' then
      if tg_op = 'DELETE' then
        if v_migrator
           or pg_catalog.current_setting('erp.type_move_clean', true)
              is not distinct from v_type_id::pg_catalog.text then
          continue;
        end if;
      elsif v_migrator
            and pg_catalog.current_setting('erp.type_move_restore', true)
                is not distinct from '1' then
        continue;
      end if;
      raise exception 'RECORD_TYPE_MOVED'
        using detail = 'records of this type moved to their own table';
    end if;
  end loop;
  return null;
end
$fn$;

-- The prologue of a transaction sets `erp.type_moves` to '0' when no type of the tenant is in a
-- state that matters: the trigger does not fire then. A path that never set it (an older build, a
-- tool, an online step) fires it, and the guard looks for itself.
create trigger records_type_moves_guard
  after insert or update or delete on tenant.records_v2
  for each row when (pg_catalog.current_setting('erp.type_moves', true) is distinct from '0')
  execute function tenant_fn.records_type_moves_guard();

-- The transitions of a column row, as in 3301 but for one rule more, the last one before
-- `updated_at`: once the column exists (`added`, `filling`, `live`) only the migrator changes its
-- `kind` or `text_class`. `create or replace` keeps the owner and the trigger.
create or replace function tenant_fn.record_type_columns_transition() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_migrator pg_catalog.bool := current_user = 'erp_migrator';
  v_move pg_catalog.text;
begin
  if tg_op = 'INSERT' then
    if v_migrator then
      return new;
    end if;
    if new.state is distinct from 'requested' then
      raise exception 'RECORD_TYPE_MIGRATOR_ONLY'
        using detail = pg_catalog.format('column: none -> %s', new.state);
    end if;
    if new.index_state not in ('none', 'requested') then
      raise exception 'RECORD_TYPE_MIGRATOR_ONLY'
        using detail = pg_catalog.format('index: none -> %s', new.index_state);
    end if;
    if new.index_attempts is distinct from 0 then
      raise exception 'RECORD_TYPE_MIGRATOR_ONLY'
        using detail = 'index: index_attempts is set by the migrator';
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not v_migrator and old.state is distinct from 'requested' then
      raise exception 'RECORD_TYPE_DELETE'
        using detail = pg_catalog.format('column: %s', old.state);
    end if;
    return old;
  end if;

  if new.state is distinct from old.state then
    v_move := old.state || ' -> ' || new.state;
    if v_move in ('requested -> added', 'requested -> live') then
      if not v_migrator then
        raise exception 'RECORD_TYPE_MIGRATOR_ONLY'
          using detail = pg_catalog.format('column: %s', v_move);
      end if;
    elsif v_move not in ('added -> filling', 'filling -> live') then
      raise exception 'RECORD_TYPE_TRANSITION'
        using detail = pg_catalog.format('column: %s', v_move);
    end if;
  end if;
  if new.index_state is distinct from old.index_state then
    v_move := old.index_state || ' -> ' || new.index_state;
    if new.index_state in ('ready', 'failed') then
      if not v_migrator then
        raise exception 'RECORD_TYPE_MIGRATOR_ONLY'
          using detail = pg_catalog.format('index: %s', v_move);
      end if;
    elsif v_move not in ('none -> requested', 'requested -> none', 'failed -> requested') then
      raise exception 'RECORD_TYPE_TRANSITION'
        using detail = pg_catalog.format('index: %s', v_move);
    end if;
  end if;
  if not v_migrator and new.index_attempts is distinct from old.index_attempts then
    raise exception 'RECORD_TYPE_MIGRATOR_ONLY'
      using detail = 'index: index_attempts is set by the migrator';
  end if;
  -- As for the placement: a new type or field id would carry an `added` or `live` column, or a
  -- `ready` index, over to another field. A new tenant id is left to the row policy.
  if not v_migrator and (new.type_id is distinct from old.type_id
                         or new.field_id is distinct from old.field_id) then
    raise exception 'RECORD_TYPE_MIGRATOR_ONLY'
      using detail = 'column: type_id and field_id are set by the migrator';
  end if;
  -- The column of the generated table was made from `kind` and `text_class` (its type, its second
  -- index): changed later, the row would describe a column that is not there, and the record store
  -- would read and write the wrong one. While `requested` there is no column and both are free.
  if not v_migrator and old.state is distinct from 'requested'
     and (new.kind is distinct from old.kind or new.text_class is distinct from old.text_class) then
    raise exception 'RECORD_TYPE_MIGRATOR_ONLY'
      using detail = 'column: kind and text_class are fixed once the column exists';
  end if;
  new.updated_at := pg_catalog.now();
  return new;
end
$fn$;
