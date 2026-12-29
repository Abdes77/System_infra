-- Moving a customer's data in, the intake core (track TIMPS1, docs/design/part-40-core.md section
-- 3 with autobuild/CORRECTIONS.md): the projects and their runs. A project is seen by the person
-- who made it and no one else (C17); every run acts as that person. No foreign key: the server
-- keeps the rows together under the project's lock. The default grants of 0001 apply.

-- `source_config` is `{ source, params, objects, account }` for a connected source, `account`
-- `{ id, label }` or null. `plan_to_ask` holds the tables with open columns that the model was not
-- asked about yet. `preview_run_id` is the finished preview that belongs to plan and staging as
-- they are, null when either changed. `version` is the plan's: a save names the one it read. It has
-- the name every such column has, by which a tenant restore finds it and raises it (docs/DECISIONS.md
-- KR3-1): the number alone does not say whether there is a plan.
create table tenant.intake_projects (
  tenant_id uuid not null,
  id uuid not null,
  name text not null,
  owner_user_id uuid not null,
  source_kind text not null,
  connection_id uuid,
  source_config jsonb not null default '{}',
  state text not null default 'open',
  options jsonb not null default '{}',
  plan jsonb,
  plan_open jsonb not null default '[]',
  plan_to_ask jsonb not null default '[]',
  version int not null default 0,
  preview_run_id uuid,
  created_at timestamptz not null default now(),
  touched_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint intake_projects_name_check check (char_length(name) between 1 and 100),
  constraint intake_projects_source_kind_check check (source_kind in ('files', 'connector')),
  constraint intake_projects_state_check check (state in ('open', 'closed', 'removing'))
);
create index intake_projects_owner_idx
  on tenant.intake_projects (tenant_id, owner_user_id, touched_at);
comment on column tenant.intake_projects.name is
  'Personal data possible: free text of the person who made the project.';
comment on column tenant.intake_projects.owner_user_id is
  'Personal data: the member who made the project.';
comment on column tenant.intake_projects.source_config is
  'Personal data possible: the label of the vendor account may name a person.';
comment on column tenant.intake_projects.plan is
  'Personal data possible: the maps of choice columns hold values of the source.';
comment on column tenant.intake_projects.plan_open is
  'Personal data possible: names columns of the source, which come from the customer''s file.';
comment on column tenant.intake_projects.plan_to_ask is
  'Personal data possible: names tables of the source, which come from the customer''s file.';
select tenant_fn.protect('tenant.intake_projects');

-- One kind of run for one job, so the sweep and a cancel know which topic to queue. A later
-- migration widens `intake_runs_kind_check` by dropping and adding it. `cursor`, `progress` and
-- `counts` are JSON objects of ids, numbers, codes, a vendor's cursors and marks, and names of
-- tables and columns; never a value of a row or a text of a document. The size of `cursor` and
-- `progress` is measured as `octet_length(<column>::text)`, here and in the server alike.
create table tenant.intake_runs (
  tenant_id uuid not null,
  id uuid not null,
  project_id uuid not null,
  kind text not null,
  state text not null default 'queued',
  phase text not null default '',
  cursor jsonb not null default '{}',
  progress jsonb not null default '{}',
  cancel_requested boolean not null default false,
  plan jsonb,
  plan_version int,
  sets_off text[] not null default '{}',
  leave_out boolean not null default false,
  counts jsonb not null default '{}',
  error_code text,
  batch_import_id uuid,
  undoes_run_id uuid,
  undone_by_run_id uuid,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  progress_at timestamptz,
  finished_at timestamptz,
  primary key (tenant_id, id),
  constraint intake_runs_kind_check check (
    kind in ('collect', 'preview', 'load', 'changes', 'undo', 'extract', 'people', 'files')
  ),
  constraint intake_runs_state_check
    check (state in ('queued', 'running', 'paused', 'done', 'failed', 'cancelled')),
  constraint intake_runs_cursor_check
    check (jsonb_typeof(cursor) = 'object' and octet_length(cursor::text) <= 1048576),
  constraint intake_runs_progress_check
    check (jsonb_typeof(progress) = 'object' and octet_length(progress::text) <= 1048576),
  constraint intake_runs_sets_off_check check (
    sets_off <@ array['workflows', 'notifications', 'webhooks', 'integrations', 'ai']::text[]
  ),
  constraint intake_runs_counts_check check (jsonb_typeof(counts) = 'object'),
  constraint intake_runs_error_code_check check (char_length(error_code) <= 64)
);
create index intake_runs_project_idx on tenant.intake_runs (tenant_id, project_id, created_at);
-- One run at a time in a project.
create unique index intake_runs_active_idx
  on tenant.intake_runs (tenant_id, project_id) where state in ('queued', 'running', 'paused');
create unique index intake_runs_batch_idx
  on tenant.intake_runs (tenant_id, batch_import_id) where batch_import_id is not null;
comment on column tenant.intake_runs.plan is
  'Personal data possible: the plan a load wrote with; its maps hold values of the source.';
select tenant_fn.protect('tenant.intake_runs');
