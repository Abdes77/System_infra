-- The intake core (track TIMPS1, docs/design/part-40-core.md section 3): what a project reads. The
-- uploaded files, the tables found in a source, and what a connected source says about itself.
-- `intake_objects` and `intake_source_info` are working rows that can be read again from their
-- source: a restore neither copies nor empties them (`transient`), and the sweep deletes them.

-- `file_id` is the row of `tenant.file_objects` that holds the bytes.
create table tenant.intake_sources (
  tenant_id uuid not null,
  id uuid not null,
  project_id uuid not null,
  file_id uuid not null,
  name text not null,
  size bigint not null,
  state text not null default 'uploading',
  error_code text,
  notices jsonb not null default '[]',
  asked_scan_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint intake_sources_state_check
    check (state in ('uploading', 'uploaded', 'staged', 'failed')),
  constraint intake_sources_notices_check check (
    case when jsonb_typeof(notices) = 'array' then jsonb_array_length(notices) <= 100 else false end
  )
);
create index intake_sources_project_idx on tenant.intake_sources (tenant_id, project_id);
comment on column tenant.intake_sources.name is
  'Personal data possible: the name of the customer''s file.';
select tenant_fn.protect('tenant.intake_sources');

-- One table of the source. `object_no` counts from 1 and is never used again in a project;
-- `object_key` is what the plan calls `source`; `bytes` is the size of `cells` and `places` as
-- text; `level` is set by the preview.
create table tenant.intake_objects (
  tenant_id uuid not null,
  project_id uuid not null,
  object_no int not null,
  object_key text not null,
  source_id uuid,
  name text not null,
  columns jsonb not null,
  signature text not null,
  rows int not null default 0,
  profiles jsonb not null,
  bytes bigint not null default 0,
  state text not null,
  level int,
  primary key (tenant_id, project_id, object_no),
  constraint intake_objects_object_no_check check (object_no >= 1),
  constraint intake_objects_object_key_check check (char_length(object_key) between 1 and 200),
  constraint intake_objects_state_check check (state in ('staging', 'ready', 'stale'))
);
create unique index intake_objects_key_idx
  on tenant.intake_objects (tenant_id, project_id, object_key);
comment on column tenant.intake_objects.object_key is
  'Personal data possible: a name from the customer''s source.';
comment on column tenant.intake_objects.name is
  'Personal data possible: a name from the customer''s source.';
comment on column tenant.intake_objects.columns is
  'Personal data possible: the column names of the customer''s source.';
comment on column tenant.intake_objects.profiles is
  'Personal data: up to 5 example values a column, as the source holds them.';
select tenant_fn.protect('tenant.intake_objects');

-- What a connected source says about itself, a page a row (`seq`). `deleted` holds a list of the
-- ids of an object's rows that the source reports as gone; the core never reads it.
create table tenant.intake_source_info (
  tenant_id uuid not null,
  project_id uuid not null,
  kind text not null,
  object text not null default '',
  seq int not null,
  items jsonb not null,
  run_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, project_id, kind, object, seq),
  constraint intake_source_info_kind_check
    check (kind in ('fields', 'pipelines', 'users', 'files', 'deleted'))
);
comment on column tenant.intake_source_info.items is
  'Personal data: the users of the old system, names of files, ids of rows of the source.';
select tenant_fn.protect('tenant.intake_source_info');
