-- The intake core (track TIMPS1, docs/design/part-40-core.md section 3): which record a row of the
-- source became, and the ledger of what each run wrote. Both go back with the records in a
-- restore.

-- `record_version` is the record's version after the intake's last write; `content_hash` is the
-- SHA-256 over the project id and the handed cells, null forces a write.
create table tenant.intake_links (
  tenant_id uuid not null,
  project_id uuid not null,
  source_object text not null,
  source_key text not null,
  type_id uuid not null,
  record_id uuid not null,
  record_version int not null,
  content_hash text,
  source_owner text,
  source_changed_at timestamptz,
  run_id uuid not null,
  primary key (tenant_id, project_id, source_object, source_key),
  constraint intake_links_source_owner_check check (char_length(source_owner) <= 254)
);
create index intake_links_record_idx on tenant.intake_links (tenant_id, type_id, record_id);
comment on column tenant.intake_links.source_object is
  'Personal data possible: a name from the customer''s source.';
comment on column tenant.intake_links.source_key is
  'Personal data possible: the id of the row at the source, which may be an e-mail address.';
comment on column tenant.intake_links.content_hash is
  'Personal data: the hash of the record''s imported values.';
comment on column tenant.intake_links.source_owner is
  'Personal data: the owner of the record at the source, an e-mail address or an id.';
select tenant_fn.protect('tenant.intake_links');

-- The ledger: one row per record write, `command_id` being the id the write claims. `pass`: 1 the
-- row, 2 its references to its own object, 3 owner or person field, 4 files; for 3 and 4
-- `import_id` and `line` are null, and `object_no` and `row_no` are 0 when staging is gone.
create table tenant.intake_writes (
  tenant_id uuid not null,
  command_id uuid not null,
  run_id uuid not null,
  seq bigint not null,
  import_id uuid,
  line int,
  object_no int not null,
  row_no int not null,
  pass smallint not null default 1,
  type_id uuid not null,
  record_id uuid not null,
  source_object text not null,
  source_key text not null,
  state text not null default 'handed',
  action text,
  written_version int,
  undo_command_id uuid,
  kept_reason text,
  primary key (tenant_id, command_id),
  constraint intake_writes_pass_check check (pass between 1 and 4),
  constraint intake_writes_state_check
    check (state in ('open', 'handed', 'written', 'refused', 'undone', 'kept')),
  constraint intake_writes_action_check check (action in ('create', 'update'))
);
create index intake_writes_run_idx on tenant.intake_writes (tenant_id, run_id, seq);
create unique index intake_writes_undo_idx
  on tenant.intake_writes (tenant_id, undo_command_id) where undo_command_id is not null;
create index intake_writes_import_idx
  on tenant.intake_writes (tenant_id, import_id) where import_id is not null;
comment on column tenant.intake_writes.source_object is
  'Personal data possible: a name from the customer''s source.';
comment on column tenant.intake_writes.source_key is
  'Personal data possible: the id of the row at the source, which may be an e-mail address.';
-- Not named `version`: a restore gives every column of that name a new number (DECISIONS KR3-1).
comment on column tenant.intake_writes.written_version is
  'The version of the record this write made; null while there is none. Never the counter of a save.';
select tenant_fn.protect('tenant.intake_writes');
