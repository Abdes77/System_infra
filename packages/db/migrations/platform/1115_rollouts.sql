-- Rollouts in waves and change sets (track T11E, docs/design/part-11.md section 3.5,
-- autobuild/steps/T11E-contract.md section 1). Additive; erp_admin gets its verbs from the
-- default privileges of 0001.
--   rollouts         one row per rollout of a published template version to the tenants pinned
--                    to the template; at most one open rollout per template.
--   rollout_targets  one row per tenant a rollout planned; no foreign key to the tenant, so a
--                    deleted tenant's row stays as history.
--   change_sets      a named list of draft operations for several templates.
--   change_set_runs  one row per change set and template it was applied to.

create table platform.rollouts (
  id uuid primary key,
  template_id uuid not null references platform.templates (id),
  target_version int not null,
  state text not null
    check (state in ('planning', 'ready', 'empty', 'running', 'paused', 'done', 'cancelled')),
  selector jsonb not null default '{}',
  wave_sizes int[] not null default '{10,50,250}',
  observe_minutes int not null default 30 check (observe_minutes between 0 and 1440),
  max_failures int not null default 0 check (max_failures >= 0),
  error_threshold int not null default 5 check (error_threshold >= 1),
  current_wave int,
  wave_done_at timestamptz,
  pause_reason text,
  note text,
  cursor jsonb not null default '{}',
  created_by uuid not null,
  created_at timestamptz not null default now(),
  planned_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  lease_until timestamptz,
  foreign key (template_id, target_version)
    references platform.template_versions (template_id, version)
);
create unique index rollouts_open_template_idx on platform.rollouts (template_id)
  where state in ('planning', 'ready', 'running', 'paused');
create index rollouts_created_idx on platform.rollouts (created_at desc, id desc);

create table platform.rollout_targets (
  rollout_id uuid not null references platform.rollouts (id),
  tenant_id uuid not null,
  wave int,
  state text not null
    check (state in ('pending', 'planned', 'blocked', 'skipped', 'applying', 'applied', 'failed',
                     'rolled_back')),
  from_version int,
  summary jsonb,
  issues jsonb,
  error_code text,
  error_message text,
  config_version int,
  errors_at_apply bigint,
  planned_at timestamptz,
  applied_at timestamptz,
  primary key (rollout_id, tenant_id)
);
create index rollout_targets_wave_idx on platform.rollout_targets (rollout_id, wave, state);

create table platform.change_sets (
  id uuid primary key,
  name text not null,
  ops jsonb not null check (jsonb_typeof(ops) = 'array'),
  created_by uuid not null,
  created_at timestamptz not null default now()
);

create table platform.change_set_runs (
  change_set_id uuid not null references platform.change_sets (id),
  template_id uuid not null references platform.templates (id),
  state text not null check (state in ('applied', 'failed', 'skipped')),
  version int,
  code text,
  issues jsonb,
  applied_by uuid not null,
  applied_at timestamptz not null default now(),
  primary key (change_set_id, template_id)
);
