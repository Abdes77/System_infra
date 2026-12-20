-- Workflow runs (docs/design/part-08.md §3.2): `workflow_definitions` keeps each published body
-- of a workflow by its hash, so a run always reads the body it started from; `workflow_runs` is
-- one row per run of a workflow (its trigger, the principal it acts as, its status and saved
-- values); `workflow_step_runs` is one row per step a run reached, in order (`seq`).
create table tenant.workflow_definitions (
  tenant_id uuid not null,
  workflow_id uuid not null,
  hash text not null,
  body jsonb not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, workflow_id, hash),
  constraint workflow_definitions_body_size check (octet_length(body::text) <= 262144)
);
select tenant_fn.protect('tenant.workflow_definitions');

create table tenant.workflow_runs (
  tenant_id uuid not null,
  id uuid not null,
  workflow_id uuid not null,
  def_hash text not null,
  config_version int not null,
  trigger_kind text not null,
  trigger_key text not null,
  type_id uuid,
  record_id uuid,
  record_version int,
  event text,
  started_by uuid,
  principal_kind text not null,
  principal_user_id uuid,
  principal_role_id uuid,
  depth smallint not null default 1,
  status text not null,
  error_code text,
  error_step_id uuid,
  vars jsonb not null default '{}',
  input jsonb,
  steps_done int not null default 0,
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (tenant_id, id),
  constraint workflow_runs_trigger_kind_check
    check (trigger_kind in ('record', 'schedule', 'button', 'webhook')),
  constraint workflow_runs_trigger_key_length check (char_length(trigger_key) <= 200),
  constraint workflow_runs_event_check check (event in ('created', 'updated', 'deleted')),
  constraint workflow_runs_principal_kind_check check (principal_kind in ('user', 'role')),
  constraint workflow_runs_principal_check check (
    (principal_kind = 'user' and principal_user_id is not null and principal_role_id is null)
    or (principal_kind = 'role' and principal_role_id is not null and principal_user_id is null)
  ),
  constraint workflow_runs_depth_check check (depth between 1 and 5),
  constraint workflow_runs_status_check
    check (status in ('running', 'waiting', 'paused', 'done', 'failed', 'cancelled')),
  constraint workflow_runs_vars_size check (octet_length(vars::text) <= 32768),
  constraint workflow_runs_input_size check (octet_length(input::text) <= 65536),
  constraint workflow_runs_steps_done_check check (steps_done <= 200)
);
create unique index workflow_runs_trigger_idx on tenant.workflow_runs (tenant_id, workflow_id, trigger_key);
create index workflow_runs_list_idx on tenant.workflow_runs (tenant_id, workflow_id, started_at desc, id);
create index workflow_runs_open_idx on tenant.workflow_runs (tenant_id, status)
  where status in ('running', 'waiting', 'paused');
create index workflow_runs_age_idx on tenant.workflow_runs (tenant_id, finished_at);
create index workflow_runs_record_idx on tenant.workflow_runs (tenant_id, record_id)
  where record_id is not null;
select tenant_fn.protect('tenant.workflow_runs');

create table tenant.workflow_step_runs (
  tenant_id uuid not null,
  id uuid not null,
  run_id uuid not null,
  step_id uuid not null,
  seq int not null,
  status text not null,
  command_id uuid not null,
  outbox_id uuid,
  wake_at timestamptz,
  email_state text default 'none',
  output jsonb not null default '{}',
  error_code text,
  error_detail text,
  started_at timestamptz,
  finished_at timestamptz,
  primary key (tenant_id, id),
  constraint workflow_step_runs_status_check
    check (status in ('queued', 'running', 'waiting', 'done', 'failed', 'skipped', 'cancelled')),
  constraint workflow_step_runs_email_state_check check (email_state in ('none', 'sending', 'sent')),
  constraint workflow_step_runs_output_size check (octet_length(output::text) <= 16384),
  constraint workflow_step_runs_error_detail_length check (char_length(error_detail) <= 500)
);
create unique index workflow_step_runs_seq_idx on tenant.workflow_step_runs (tenant_id, run_id, seq);
create unique index workflow_step_runs_command_idx on tenant.workflow_step_runs (tenant_id, command_id);
select tenant_fn.protect('tenant.workflow_step_runs');
