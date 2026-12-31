-- The rule of the restore functions, two cases more (docs/contracts/tenancy.md §2.5;
-- docs/design/part-38.md §2.5; track TS10B; finding TS10A-F3). The functions of 3810 and 3811 run
-- as erp_migrator. The rule of 3811 asks what erp_admin may write by the privileges of the table;
-- where a trigger narrows that right and lets the migrator pass, it did not see it. So through the
-- functions erp_admin could write:
--
-- 1. `record_type_placements`, `record_type_columns` and `record_type_move_dirty` (3301): a `moved`
--    placement with any table name, a `live` column row, and with an empty page the removal of a
--    `moved` placement. They are left alone, not refused: every restore stages the first two, one
--    of an older server too. They are not compared by the function: the guard of the check phase
--    found the two sides equal.
-- 2. `records` and `record_index` of a tenant in the layout `split`, which the guard of 0255 closes
--    to every role but the migrator. No list reads them there, but `pnpm db:storage revert` does:
--    with a state row it keeps the newer version of a record both tables have; without one, where
--    the default of the database is `split`, it also keeps every old record the new table lacks. So
--    a planted row came to life with a revert.
--
-- A restore loses nothing by 2. A swap goes on only when the row of `storage_state` is the same live
-- and in the snapshot (the rule `compare`), and the engine refuses when the layouts differ, the
-- default of the database included. So the tenant was `split` at the restore point and is now;
-- between the two no app role could write these tables, while the migrator only removes old copies
-- there or changes that very row. The records themselves are in `records_v2` and `record_index_v2`,
-- which a restore replaces as before. A tenant in the layout `legacy` or `copying` gets its old
-- tables back as before.
--
-- The two big functions stay as 3811 made them: they know `leave`, and they set `app.tenant_id`
-- before they ask, which this rule needs (the row policy of `storage_state` shows the rows of that
-- tenant only). `create or replace` keeps the owner and the grants (none but the owner's). Points
-- 1, 2, 3 and 4 are those of 3811, unchanged; for a new table see the comment there.
create or replace function tenant_fn.rule_of_restore(p_table pg_catalog.text) returns pg_catalog.text
language plpgsql
stable
set search_path = pg_catalog, pg_temp
as $fn$
declare
  v_relid pg_catalog.oid;
  v_layout pg_catalog.text;
begin
  -- 1. What is never rewound.
  if p_table is null
     or p_table in ('audit_log', 'outbox', 'jobs_done', 'staff_access', 'restore_stage')
     or pg_catalog.left(p_table, 6) = 'audit_'
     or pg_catalog.left(p_table, 7) = 'outbox_' then
    return 'refuse';
  end if;
  select c.oid into v_relid
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant'
     and c.relname::pg_catalog.text = p_table
     and c.relkind in ('r', 'p')
     and not c.relispartition;
  if v_relid is null then
    return 'refuse';
  end if;
  -- 2. The record layout: every restore stages it, and only the migrator may change it.
  if p_table = 'storage_state' then
    return 'compare';
  end if;
  -- 2a. Where the records of a type live, the column rows of its generated table, and the notes of a
  -- move.
  if p_table in ('record_type_placements', 'record_type_columns', 'record_type_move_dirty') then
    return 'leave';
  end if;
  -- 2b. The old record tables of a tenant in the layout `split`: its own row, else the default of
  -- this database, as the guard of 0255 reads it.
  if p_table in ('records', 'record_index') then
    v_layout := coalesce(
      (select s.value from tenant.storage_state s
        where s.tenant_id =
              nullif(pg_catalog.current_setting('app.tenant_id', true), '')::pg_catalog.uuid
          and s.key = 'records'),
      (select d.value from storage.defaults d where d.key = 'records'));
    if v_layout = 'split' then
      return 'leave';
    end if;
  end if;
  -- 3. What a restore must replace although erp_admin may not insert or delete there: histories,
  -- indexes the database keeps itself, and rows that are archived, never deleted.
  if p_table in ('config_versions', 'config_object_revs', 'record_versions', 'record_index',
                 'record_index_fields', 'record_index_v2', 'activity', 'file_objects',
                 'print_outputs', 'legal_entities') then
    return 'replace';
  end if;
  -- 4. Every other table: only what erp_admin may write itself.
  if pg_catalog.has_table_privilege('erp_admin', v_relid, 'INSERT')
     and pg_catalog.has_table_privilege('erp_admin', v_relid, 'DELETE') then
    return 'replace';
  end if;
  return 'refuse';
end
$fn$;
