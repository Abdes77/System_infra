-- Links of stored rollups (part 7, docs/design/part-07.md 2.21 and 3.3): for a `job` field with a
-- rollup (`SUM(invoice_line.amount)`), the record each source row last counted for. Moving a line
-- from invoice A to invoice B then recomputes both: the old target comes from this table, the new
-- one from the line. One row per field and source row; the store keeps it in the change that
-- writes the field's values.
create table tenant.formula_links (
  tenant_id uuid not null,
  field_id uuid not null,
  source_record_id uuid not null,
  target_record_id uuid not null,
  primary key (tenant_id, field_id, source_record_id)
);
create index formula_links_target_idx
  on tenant.formula_links (tenant_id, field_id, target_record_id);
select tenant_fn.protect('tenant.formula_links');
