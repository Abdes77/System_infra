-- The intake core (track TIMPS1, docs/design/part-40-core.md section 3): the staged rows, raw
-- values of the customer's old system before any field rule applies to them. Working rows that can
-- be read again from their source: a restore neither copies nor empties them (`transient`), and
-- the sweep deletes them 30 days after the project's last activity.

-- `cells` holds text or null in the order of the object's `columns`; a shorter array ends in
-- empty cells. `places` says for documents where each value was read from, in the order of
-- `cells`: each null or `{ place, from, unsure? }`, never a value. `read_id` makes a page that is
-- read twice write its rows once; it is null for files and for documents. The preview sets
-- `source_key`, `outcome`, `reason`, `issues` and `record_id`; the load sets `result`.
create table tenant.intake_rows (
  tenant_id uuid not null,
  project_id uuid not null,
  object_no int not null,
  row_no int not null,
  cells jsonb not null,
  places jsonb,
  read_id text,
  source_changed_at timestamptz,
  source_key text,
  outcome text,
  reason text,
  issues jsonb not null default '[]',
  record_id uuid,
  result text,
  primary key (tenant_id, project_id, object_no, row_no),
  constraint intake_rows_row_no_check check (row_no >= 1),
  constraint intake_rows_cells_check check (jsonb_typeof(cells) = 'array'),
  constraint intake_rows_places_check check (places is null or jsonb_typeof(places) = 'array'),
  constraint intake_rows_outcome_check
    check (outcome in ('create', 'update', 'unchanged', 'skip')),
  constraint intake_rows_issues_check check (
    case when jsonb_typeof(issues) = 'array' then jsonb_array_length(issues) <= 20 else false end
  ),
  constraint intake_rows_result_check check (result in ('created', 'updated', 'skipped'))
);
create unique index intake_rows_read_idx
  on tenant.intake_rows (tenant_id, project_id, object_no, read_id) where read_id is not null;
create index intake_rows_source_key_idx
  on tenant.intake_rows (tenant_id, project_id, object_no, source_key);
create index intake_rows_open_idx
  on tenant.intake_rows (tenant_id, project_id, object_no, row_no)
  where result is null and outcome in ('create', 'update');
comment on column tenant.intake_rows.cells is
  'Personal data: the raw values of the customer''s source.';
comment on column tenant.intake_rows.read_id is
  'Personal data possible: the id of the row at the source, which may be an e-mail address.';
comment on column tenant.intake_rows.source_key is
  'Personal data possible: the id of the row at the source, which may be an e-mail address.';
select tenant_fn.protect('tenant.intake_rows');

-- References by another column than the id. `key_hash` is the SHA-256 of the cell trimmed,
-- lower-cased, inner white space as one space: an index over text of any length fails above about
-- 2,700 bytes.
create table tenant.intake_keys (
  tenant_id uuid not null,
  project_id uuid not null,
  object_no int not null,
  column_no int not null,
  key_hash text not null,
  row_no int not null,
  primary key (tenant_id, project_id, object_no, column_no, key_hash, row_no)
);
comment on column tenant.intake_keys.key_hash is
  'Personal data: the hash of a value of the source; whoever knows the value can recompute it.';
select tenant_fn.protect('tenant.intake_keys');
