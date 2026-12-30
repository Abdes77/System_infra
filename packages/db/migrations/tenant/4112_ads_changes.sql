-- Advertising (track TADS, docs/design/part-41.md section 7, autobuild/SPEC.md Q41.1111 and
-- Q41.1114): the plans of a tenant (`ads_plans`), what each version of a plan said
-- (`ads_plan_versions`), and the journal (`ads_changes`): one row per change that is wanted at a
-- platform. The unique `change_key` is what keeps a change from being sent twice. No foreign key
-- (Q41.1111): ids inside the tenant are checked in code under the tenant's lock. `updated_at` is
-- set by the writer.
create table tenant.ads_plans (
  tenant_id uuid not null,
  id uuid not null,
  status text not null default 'draft',
  -- Moves with every save.
  current_version integer not null,
  -- Null until a launch; set by a launch only.
  running_version integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_plans_status_check check (status in ('draft', 'running', 'ended')),
  constraint ads_plans_current_version_min check (current_version >= 1),
  constraint ads_plans_running_version_range
    check (running_version between 1 and current_version),
  -- An ended plan may have ended before it ever ran.
  constraint ads_plans_running_version_status
    check (case status when 'draft' then running_version is null
                       when 'running' then running_version is not null
                       else true end)
);
select tenant_fn.protect('tenant.ads_plans');

create table tenant.ads_plan_versions (
  tenant_id uuid not null,
  plan_id uuid not null,
  version integer not null,
  plan jsonb not null,
  hash text not null,
  source text not null,
  -- What is wrong with the plan. It stops a launch, so it is always given, also when empty.
  problems jsonb not null,
  -- The proven claims and brands the texts were checked with.
  facts jsonb not null,
  by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, plan_id, version),
  constraint ads_plan_versions_version_min check (version >= 1),
  constraint ads_plan_versions_plan_size check (octet_length(plan::text) <= 262144),
  constraint ads_plan_versions_hash_check check (hash ~ '^[0-9a-f]{64}$'),
  constraint ads_plan_versions_source_check check (source in ('ai', 'staff')),
  constraint ads_plan_versions_problems_check
    check (jsonb_typeof(problems) = 'array' and octet_length(problems::text) <= 65536),
  constraint ads_plan_versions_facts_size check (octet_length(facts::text) <= 262144)
);
select tenant_fn.protect('tenant.ads_plan_versions');

create table tenant.ads_changes (
  tenant_id uuid not null,
  id uuid not null,
  account_id uuid not null,
  plan_id uuid,
  change_key text not null,
  -- The kernel's shapes (`@erp/ads`): only their size is checked here.
  action jsonb not null,
  basis jsonb not null,
  reason jsonb not null,
  -- Whether it can raise spending: always given by the writer, never assumed.
  raising boolean not null,
  state text not null,
  -- Why it waits, exactly in `waiting`, and why it was cancelled. The lists are code (TADSS15a).
  wait_reason text,
  cancel_reason text,
  -- Rises at every claim, without a limit: a pause is tried without an end.
  attempt integer not null default 0,
  -- How often a read-back found the change not done: the limit of 5 (Q41.1154) counts this.
  unapplied integer not null default 0,
  -- The first claim (never moved) and the last one.
  first_sent_at timestamptz,
  sent_at timestamptz,
  read_back_at timestamptz,
  missing_reads smallint not null default 0,
  next_at timestamptz,
  -- The finished steps, and whether some of the change is done at the platform and some is not.
  steps jsonb not null default '[]',
  partial boolean not null default false,
  -- `{ key, at }`: the changing step that was last about to be sent.
  open_step jsonb,
  -- The change it is sent under.
  joined_to uuid,
  guard jsonb,
  before jsonb,
  external_id text,
  error jsonb,
  -- The platform's words: for staff only.
  error_message text,
  noted jsonb,
  -- What an answer of the platform asks of a person, and whether the account waits with it.
  need text,
  need_who text,
  need_since timestamptz,
  holds_account boolean not null default false,
  approved_by uuid,
  approved_at timestamptz,
  decided_by_staff uuid,
  undo_of uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint ads_changes_change_key_key unique (tenant_id, change_key),
  constraint ads_changes_change_key_check check (change_key ~ '^[0-9a-f]{64}$'),
  constraint ads_changes_action_size check (octet_length(action::text) <= 65536),
  constraint ads_changes_basis_size check (octet_length(basis::text) <= 65536),
  constraint ads_changes_reason_size check (octet_length(reason::text) <= 65536),
  constraint ads_changes_state_check
    check (state in ('proposed', 'waiting', 'ready', 'sending', 'unknown', 'applied', 'failed',
                     'refused', 'cancelled')),
  constraint ads_changes_wait_reason_pattern check (wait_reason ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint ads_changes_wait_reason_state
    check ((state = 'waiting') = (wait_reason is not null)),
  constraint ads_changes_cancel_reason_pattern check (cancel_reason ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint ads_changes_cancel_reason_state
    check (cancel_reason is null or state = 'cancelled'),
  constraint ads_changes_attempt_min check (attempt >= 0),
  constraint ads_changes_unapplied_min check (unapplied >= 0),
  constraint ads_changes_missing_reads_min check (missing_reads >= 0),
  constraint ads_changes_sent_at_state
    check (sent_at is not null or state not in ('sending', 'unknown', 'applied')),
  constraint ads_changes_first_sent_at_check check (first_sent_at is not null or sent_at is null),
  constraint ads_changes_steps_check
    check (jsonb_typeof(steps) = 'array' and octet_length(steps::text) <= 65536),
  constraint ads_changes_partial_state
    check (not partial or state in ('ready', 'waiting', 'sending', 'unknown')),
  -- `case` keeps the order: `-` is an error on a value that is no object.
  constraint ads_changes_open_step_check
    check (case when open_step is null then true
                when jsonb_typeof(open_step) <> 'object' then false
                else open_step - 'key' - 'at' = '{}'
                     and jsonb_typeof(open_step -> 'key') is not distinct from 'string'
                     and jsonb_typeof(open_step -> 'at') is not distinct from 'string'
                     and char_length(open_step ->> 'key') + char_length(open_step ->> 'at') <= 300
                end),
  constraint ads_changes_open_step_state
    check (open_step is null or state in ('sending', 'unknown')),
  constraint ads_changes_guard_size check (octet_length(guard::text) <= 65536),
  constraint ads_changes_before_size check (octet_length(before::text) <= 65536),
  constraint ads_changes_external_id_length check (char_length(external_id) between 1 and 200),
  constraint ads_changes_external_id_state check (external_id is null or state = 'applied'),
  constraint ads_changes_error_size check (octet_length(error::text) <= 65536),
  constraint ads_changes_error_message_length check (char_length(error_message) <= 1000),
  constraint ads_changes_noted_size check (octet_length(noted::text) <= 65536),
  constraint ads_changes_need_together
    check (num_nulls(need, need_who, need_since) in (0, 3)),
  constraint ads_changes_need_pattern check (need ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint ads_changes_need_who_check check (need_who in ('tenant', 'staff')),
  constraint ads_changes_need_state check (need is null or state in ('waiting', 'failed')),
  constraint ads_changes_holds_account_state
    check (not holds_account or (state = 'waiting' and need is not null)),
  constraint ads_changes_approved_together check (num_nulls(approved_by, approved_at) in (0, 2))
);
-- What is due, per state.
create index ads_changes_due_idx on tenant.ads_changes (tenant_id, state, next_at);
-- The list of an account, newest first.
create index ads_changes_account_idx
  on tenant.ads_changes (tenant_id, account_id, created_at desc);
-- What is in flight: its money counts.
create index ads_changes_in_flight_idx on tenant.ads_changes (tenant_id, account_id)
  where state in ('sending', 'unknown');
create index ads_changes_holds_idx on tenant.ads_changes (tenant_id, account_id)
  where holds_account;
select tenant_fn.protect('tenant.ads_changes');

-- A version never changes. Only the daily cleaning of `erp_client` deletes (Q41.1119: changes after
-- 25 months, plans with their versions 25 months after their end); staff never delete a row. A
-- deleted tenant's rows go with `tenant_fn.purge_tenant`, which is not bound by this.
revoke update on tenant.ads_plan_versions from erp_client, erp_admin;
revoke delete on tenant.ads_plans, tenant.ads_plan_versions, tenant.ads_changes from erp_admin;
