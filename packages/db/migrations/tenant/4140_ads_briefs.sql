-- The campaign planner (track TADA, autobuild/SPEC.md Q41.1401): its runs and what outlives them.
-- Both tables name rows of other tracks by plain id (`plan_id`), without a foreign key. Codes
-- (`cause`, `stage`, `waiting_for`, `error`) have a shape and no closed list here, and the shapes
-- inside the jsonb columns are the code's. Every time but `updated_at` is given by the code, so
-- the columns that must be there have no default.

-- One row per run, at most one of them open per tenant. `cause_mark` is the entry of
-- `ads_planner_state.pending` the run took, `woken_by` the entry that last ended a wait. A lease
-- (`lease_id`, `lease_until`) lets one worker write at a time. A wait without `wait_until` lasts
-- until somebody wakes the run. `progress_at` is when somebody last worked on it.
create table tenant.ads_briefs (
  tenant_id uuid not null,
  id uuid not null,
  status text not null default 'open',
  cause text not null,
  cause_mark uuid,
  stage text not null,
  work jsonb not null default '{}',
  brief jsonb,
  brief_hash text,
  instruction_hash text,
  plan_id uuid,
  plan_version int,
  asks int not null default 0,
  attempt smallint not null default 0,
  lease_id uuid,
  lease_until timestamptz,
  waiting_for text,
  waiting_since timestamptz,
  wait_until timestamptz,
  woken_by uuid,
  error text,
  started_at timestamptz not null,
  deadline_at timestamptz not null,
  progress_at timestamptz not null,
  ended_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_briefs_status_check
    check (status in ('open', 'needs', 'done', 'failed', 'dropped')),
  constraint ads_briefs_cause_shape check (cause ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint ads_briefs_stage_shape check (stage ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint ads_briefs_waiting_for_shape check (waiting_for ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint ads_briefs_error_shape check (error ~ '^[a-z][a-z0-9_]{0,59}$'),
  constraint ads_briefs_brief_hash_shape check (brief_hash ~ '^[0-9a-f]{64}$'),
  constraint ads_briefs_instruction_hash_shape check (instruction_hash ~ '^[0-9a-f]{64}$'),
  constraint ads_briefs_work_object check (jsonb_typeof(work) = 'object'),
  constraint ads_briefs_work_size check (octet_length(work::text) <= 262144),
  constraint ads_briefs_brief_object check (jsonb_typeof(brief) = 'object'),
  constraint ads_briefs_asks_min check (asks >= 0),
  constraint ads_briefs_attempt_min check (attempt >= 0),
  constraint ads_briefs_ended_pair check ((status = 'open') = (ended_at is null)),
  constraint ads_briefs_lease_pair check ((lease_id is null) = (lease_until is null)),
  constraint ads_briefs_waiting_pair check ((waiting_for is null) = (waiting_since is null)),
  constraint ads_briefs_wait_until_waiting check (wait_until is null or waiting_for is not null)
);
-- One run at a time.
create unique index ads_briefs_open_idx on tenant.ads_briefs (tenant_id) where status = 'open';
-- Runs that ended long ago are deleted, the oldest first.
create index ads_briefs_ended_idx on tenant.ads_briefs (tenant_id, ended_at)
  where ended_at is not null;
select tenant_fn.protect('tenant.ads_briefs');

-- What outlives a run, one row per tenant. `values` and `media` are what staff set (`version` and
-- `set_by` belong to these two); `pending` the causes that wait, each `{ id, cause, key, at,
-- takeOver, tries }`; `last` what the last saved and the last launched version were made from;
-- `claims` every text of ours that may still run with the facts its claims rest on (Q41.1433), a
-- column of its own because each run writes `last` anew; `refreshed` the ads changed lately;
-- `month_done` the month whose monthly run was made; `looked_at` the job's last look.
create table tenant.ads_planner_state (
  tenant_id uuid not null,
  "values" jsonb not null default '{}',
  media jsonb not null default '[]',
  version int not null default 1,
  set_by uuid,
  pending jsonb not null default '[]',
  last jsonb not null default '{}',
  claims jsonb not null default '{}',
  refreshed jsonb not null default '[]',
  split_open boolean not null default false,
  month_done text,
  looked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (tenant_id),
  constraint ads_planner_state_values_object check (jsonb_typeof("values") = 'object'),
  constraint ads_planner_state_values_size check (octet_length("values"::text) <= 32768),
  constraint ads_planner_state_media_list check (
    case when jsonb_typeof(media) = 'array' then jsonb_array_length(media) <= 20 else false end
  ),
  constraint ads_planner_state_pending_list check (
    case when jsonb_typeof(pending) = 'array' then jsonb_array_length(pending) <= 50 else false end
  ),
  constraint ads_planner_state_last_object check (jsonb_typeof(last) = 'object'),
  constraint ads_planner_state_last_size check (octet_length(last::text) <= 262144),
  constraint ads_planner_state_claims_object check (jsonb_typeof(claims) = 'object'),
  constraint ads_planner_state_claims_size check (octet_length(claims::text) <= 262144),
  constraint ads_planner_state_refreshed_array check (jsonb_typeof(refreshed) = 'array'),
  constraint ads_planner_state_refreshed_size check (octet_length(refreshed::text) <= 32768),
  constraint ads_planner_state_month_done_shape check (month_done ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
select tenant_fn.protect('tenant.ads_planner_state');
