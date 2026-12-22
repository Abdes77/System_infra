-- Fleet health, alerts and the hourly isolation check (track T11D, docs/design/part-11.md
-- section 3.4). Additive; erp_admin gets its verbs from the default privileges of 0001.
--   tenant_health     one row per tenant: the snapshot of measured facts the health pass rewrites;
--                     it goes with its tenant (on delete cascade).
--   alerts            one row per alert; at most one open row per key.
--   isolation_checks  one row per run of the isolation probe; the fleet tick deletes rows older
--                     than 90 days.

create table platform.tenant_health (
  tenant_id uuid primary key references platform.tenants (id) on delete cascade,
  refreshed_at timestamptz not null,
  state text not null check (state in ('ok', 'watch', 'bad')),
  reasons jsonb not null default '[]' check (jsonb_typeof(reasons) = 'array'),
  last_active_day date,
  api_calls_7d bigint not null default 0,
  api_errors_7d bigint not null default 0,
  emails_30d bigint not null default 0,
  ai_tokens_30d bigint not null default 0,
  records bigint,
  seats int,
  storage_bytes bigint,
  open_job_failures int not null default 0,
  config_version int,
  pins jsonb not null default '[]'
);
create index tenant_health_state_idx on platform.tenant_health (state, tenant_id);

create table platform.alerts (
  id uuid primary key,
  key text not null,
  rule text not null,
  severity text not null check (severity in ('info', 'warning', 'critical')),
  code text not null,
  subject_kind text not null
    check (subject_kind in ('platform', 'database', 'tenant', 'rollout', 'operation')),
  subject_id text,
  params jsonb not null default '{}',
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  acknowledged_at timestamptz,
  acknowledged_by uuid,
  notified_at timestamptz
);
create unique index alerts_open_key_idx on platform.alerts (key) where resolved_at is null;
create index alerts_resolved_seen_idx on platform.alerts (resolved_at, last_seen_at desc);

create table platform.isolation_checks (
  id uuid primary key,
  checked_at timestamptz not null default now(),
  ok boolean not null,
  duration_ms int not null,
  databases jsonb not null
);
