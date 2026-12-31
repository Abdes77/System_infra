-- The rule of the restore functions, one table more (docs/contracts/tenancy.md §2.5;
-- docs/design/part-38.md §2.5; track TS10B, merge of main). `tenant.country_pack_entities` (1420,
-- track T14K) says which country pack was applied to which legal entity. A restore puts it back with
-- `legal_entities` (kind `restore`), but no app role may delete there, because an applied pack is
-- never taken back; so point 4 of the rule refused the table, and with it every restore. Point 3
-- names it, beside `legal_entities`, which is there for the same reason.
--
-- Nothing else changes: the function is that of 3812, and the two big functions stay as 3811 made
-- them. `create or replace` keeps the owner and the grants (none but the owner's). For a new table
-- see the comment in 3811.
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
  -- indexes the database keeps itself, and rows that are archived or never taken back.
  if p_table in ('config_versions', 'config_object_revs', 'record_versions', 'record_index',
                 'record_index_fields', 'record_index_v2', 'activity', 'file_objects',
                 'print_outputs', 'legal_entities', 'country_pack_entities') then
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
