-- The rule of the restore functions, four tables more (docs/contracts/tenancy.md §2.5;
-- docs/design/part-38.md §2.5; docs/design/part-15.md; track TS10B, fourth merge of main).
-- `tenant.rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` and `document_renders` come with track T15D
-- (1512, 1513). They are of kind `guard`: every restore stages them, and one is refused when the live
-- rows are not those of the snapshot. `erp_admin` may not both insert and delete there, so point 4 of
-- the rule answered `refuse`, and with it every restore of every workspace failed as `invalid_table`.
--
-- They are compared, not replaced. The functions run as `erp_migrator`, whom the guards of 1510 let
-- pass, so `replace` would let `erp_admin` write a posted invoice through them. With `compare` the swap
-- raises `changed_since:<table>` before it deletes anything when the staged rows are not the live ones,
-- and never writes the table. A restore loses nothing: it only goes on when the two are equal.
--
-- Nothing else changes: the function is that of 3814, and the two big functions stay as 3811 made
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
     or p_table in ('audit_log', 'outbox', 'jobs_done', 'staff_access', 'restore_stage',
                    'sites', 'site_versions', 'site_approvals', 'site_flags')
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
  -- 2. What a restore stages and never rewinds: the record layout, which only the migrator may change,
  -- and the documents that must be kept: invoices with their lines and tax rows, and the stored files
  -- of posted ones.
  if p_table in ('storage_state', 'rt_invoice', 'rt_invoice_line', 'rt_invoice_tax',
                 'document_renders') then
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
