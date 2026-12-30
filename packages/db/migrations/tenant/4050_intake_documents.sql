-- Documents as sources of an import (track TIMPU, docs/design/part-40-documents.md section 3 as
-- changed by autobuild/CORRECTIONS.md 7): how far a document is read, and what the reader gave of
-- it. Working rows that can be read again from the customer's file: a restore neither copies nor
-- empties them (`transient`), its replay hook `intake.stop` deletes them. They go with their source,
-- with the staging of the project and with an erasure.

-- One row a document. `resume` is what the reader is given to go on from, `position` how far the
-- writing of its last answer got (part, table, row); both null: read to the end and written. The
-- limits of `resume` (16 kB) and `state` (256,000 bytes) count their JSON and are kept by the
-- server; the text of a `jsonb` has a space after each comma and colon, at most half as much again,
-- so the checks here stand at one and a half times. `state_no` goes up with every stored state.
create table tenant.intake_documents (
  tenant_id uuid not null,
  source_id uuid not null,
  project_id uuid not null,
  sha256 text not null,
  format text not null,
  resume jsonb,
  position jsonb,
  objects jsonb not null default '{}',
  estimate jsonb,
  confirmed_by uuid,
  confirmed_at timestamptz,
  confirmed jsonb,
  state jsonb,
  state_no int not null default 0,
  outcome jsonb,
  created_at timestamptz not null default now(),
  primary key (tenant_id, source_id),
  constraint intake_documents_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint intake_documents_format_check
    check (format in ('pdf', 'docx', 'eml', 'html', 'text', 'image')),
  constraint intake_documents_resume_check
    check (jsonb_typeof(resume) = 'object' and octet_length(resume::text) <= 24576),
  constraint intake_documents_position_check check (jsonb_typeof(position) = 'object'),
  constraint intake_documents_objects_check check (
    case when jsonb_typeof(objects) = 'object'
      then jsonb_array_length(jsonb_path_query_array(objects, '$.keyvalue()')) <= 100
      else false end
  ),
  constraint intake_documents_estimate_check check (jsonb_typeof(estimate) = 'object'),
  constraint intake_documents_confirmed_check check (
    num_nulls(confirmed_by, confirmed_at, confirmed) in (0, 3)
    and (confirmed is null or jsonb_typeof(confirmed) = 'object')
  ),
  constraint intake_documents_state_check
    check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 384000),
  constraint intake_documents_state_no_check check (state_no >= 0),
  constraint intake_documents_outcome_check check (jsonb_typeof(outcome) = 'object')
);
create index intake_documents_project_idx on tenant.intake_documents (tenant_id, project_id);
comment on column tenant.intake_documents.resume is
  'Personal data possible: names and columns of tables of the customer''s document.';
comment on column tenant.intake_documents.objects is
  'Personal data possible: column names of the customer''s document.';
comment on column tenant.intake_documents.confirmed_by is
  'Personal data: the member who agreed to the reading.';
comment on column tenant.intake_documents.state is
  'Personal data possible: names and columns of tables of the customer''s document.';
select tenant_fn.protect('tenant.intake_documents');

-- What one call of the reader gave, in one row or several (`part_no`, from 1 through the document),
-- written once. `tables` holds the heads only: number, name, columns, page; the rows stand in
-- `intake_rows`. `lines` can be emptied alone. The sweep asks by the project, hence the index.
create table tenant.intake_document_parts (
  tenant_id uuid not null,
  source_id uuid not null,
  part_no int not null,
  project_id uuid not null,
  pages jsonb not null default '[]',
  lines jsonb not null default '[]',
  tables jsonb not null default '[]',
  notices jsonb not null default '[]',
  primary key (tenant_id, source_id, part_no),
  constraint intake_document_parts_part_no_check check (part_no >= 1),
  constraint intake_document_parts_pages_check check (jsonb_typeof(pages) = 'array'),
  constraint intake_document_parts_lines_check check (jsonb_typeof(lines) = 'array'),
  constraint intake_document_parts_tables_check check (jsonb_typeof(tables) = 'array'),
  constraint intake_document_parts_notices_check check (jsonb_typeof(notices) = 'array')
);
create index intake_document_parts_project_idx
  on tenant.intake_document_parts (tenant_id, project_id);
comment on column tenant.intake_document_parts.lines is
  'Personal data: the text of the customer''s document.';
comment on column tenant.intake_document_parts.tables is
  'Personal data possible: names and columns of tables of the customer''s document.';
select tenant_fn.protect('tenant.intake_document_parts');

-- As what a pasted text is read, by the document reader. On the source itself, because a restore
-- empties the two tables above; null, right for every row there is, leaves it to the file.
alter table tenant.intake_sources add column read_as text
  constraint intake_sources_read_as_check check (read_as in ('text', 'html'));
