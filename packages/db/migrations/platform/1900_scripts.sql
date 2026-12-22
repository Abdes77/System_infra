-- Scripts (track T19A, docs/design/part-19.md 2.10 and 3.1): staff-authored code kept on the
-- platform, never in the tenant's configuration. `scripts` and `script_versions` are written only
-- by the staff API; the tenant side reads them through platform functions that never return code
-- (migration 1901). The tables carry no grant lines: erp_admin gets the table verbs through the
-- default privileges of 0001 and erp_client gets nothing (as 3600_inbox_routes.sql says).
-- `scripts` and `script_tenant_policy` go with the tenant (cascade), `script_versions` with its
-- script. `script_deployments` and `script_operations` have no foreign key: a deployment outlives
-- a deleted tenant so the sweep can still remove its sandbox copy, and the operations are removed
-- by the tenant deletion itself (T19B). `script_versions.member_id` replaces the grant of the
-- design: staff need no customer permission, so there are no access grants (owner, 9 December
-- 2026).
create table platform.scripts (
  id uuid primary key,
  tenant_id uuid not null references platform.tenants (id) on delete cascade,
  key text not null,
  name text not null,
  purpose text not null,
  active_version_id uuid,
  killed_at timestamptz,
  killed_by uuid,
  kill_reason text,
  version int not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid not null,
  updated_at timestamptz not null default now(),
  updated_by uuid not null,
  unique (tenant_id, key),
  constraint scripts_key_check check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  constraint scripts_name_check check (char_length(name) between 1 and 100),
  constraint scripts_purpose_check check (char_length(purpose) between 1 and 1000),
  constraint scripts_version_check check (version >= 1)
);

create table platform.script_versions (
  id uuid primary key,
  script_id uuid not null references platform.scripts (id) on delete cascade,
  tenant_id uuid not null,
  number int not null,
  state text not null,
  source text not null,
  compiled text,
  sha256 text,
  diagnostics jsonb not null default '[]',
  sdk_version int not null default 1,
  role_key text,
  role_id uuid,
  role_hash text,
  connections jsonb not null default '[]',
  limits jsonb not null default '{}',
  author_id uuid not null,
  author_name text not null,
  member_id uuid,
  submitted_at timestamptz,
  approval text,
  approved_by uuid,
  approved_name text,
  approved_at timestamptz,
  flagged boolean not null default false,
  activated_at timestamptz,
  refused_code text,
  refused_detail jsonb,
  restored_from uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (script_id, number),
  constraint script_versions_number_check check (number >= 1),
  constraint script_versions_state_check
    check (state in ('draft', 'submitted', 'approved', 'active', 'superseded', 'refused', 'withdrawn')),
  constraint script_versions_source_check check (octet_length(source) <= 102400),
  constraint script_versions_compiled_check
    check (compiled is null or octet_length(compiled) <= 204800),
  constraint script_versions_approval_check check (approval in ('second_staff', 'step_up'))
);
create unique index script_versions_open_idx
  on platform.script_versions (script_id) where state in ('draft', 'submitted', 'approved');
create index script_versions_tenant_idx on platform.script_versions (tenant_id, script_id);

create table platform.script_tenant_policy (
  tenant_id uuid primary key references platform.tenants (id) on delete cascade,
  blocked boolean not null,
  reason text not null,
  set_by uuid not null,
  set_at timestamptz not null default now(),
  constraint script_tenant_policy_reason_check check (length(btrim(reason)) >= 10)
);

create table platform.script_settings (
  id int primary key,
  two_person_since timestamptz,
  constraint script_settings_id_check check (id = 1)
);
insert into platform.script_settings (id, two_person_since) values (1, null);

create table platform.script_deployments (
  name text primary key,
  tenant_id uuid not null,
  version_id uuid not null,
  deployed_at timestamptz not null default now(),
  removed_at timestamptz
);
create index script_deployments_live_idx
  on platform.script_deployments (deployed_at) where removed_at is null;

create table platform.script_operations (
  id uuid primary key,
  tenant_id uuid not null,
  script_id uuid,
  version_id uuid,
  kind text not null,
  state text not null default 'queued',
  requested_by uuid not null,
  payload jsonb not null default '{}',
  cursor jsonb not null default '{}',
  result jsonb,
  error_code text,
  attempts int not null default 0,
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  constraint script_operations_kind_check check (kind in ('activate', 'test', 'notice')),
  constraint script_operations_state_check
    check (state in ('queued', 'running', 'done', 'failed')),
  constraint script_operations_result_check
    check (result is null or octet_length(result::text) <= 131072)
);
create index script_operations_due_idx on platform.script_operations (state, created_at);
create index script_operations_tenant_idx on platform.script_operations (tenant_id, created_at desc);
