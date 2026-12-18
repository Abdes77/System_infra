-- Runs of scripts (track T19A, docs/design/part-19.md 2.11 and 3.1): one row per run, written
-- through commitChange so each start and end leaves an audit row the tenant reads. `token_hash` is
-- the hex SHA-256 of the run token's secret, cleared when the run ends. No foreign key: the script
-- and its version live on the platform. The job `scripts.cleanup` (T19C) nulls `logs` after 30
-- days, `output` after one day and deletes the row after 90 days.
create table tenant.script_invocations (
  tenant_id uuid not null,
  id uuid not null,
  script_id uuid not null,
  version_id uuid not null,
  script_key text not null,
  number int not null,
  trigger text not null,
  trigger_ref text,
  started_by uuid,
  read_only boolean not null default false,
  status text not null default 'running',
  error_code text,
  error_detail text,
  token_hash text,
  token_expires_at timestamptz,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  duration_ms int,
  cpu_ms int,
  api_calls int not null default 0,
  connector_calls int not null default 0,
  hosts text[] not null default '{}',
  input_bytes int not null default 0,
  output_bytes int not null default 0,
  output jsonb,
  logs jsonb,
  primary key (tenant_id, id),
  constraint script_invocations_script_key_check check (char_length(script_key) <= 40),
  constraint script_invocations_trigger_check check (trigger in ('workflow', 'datasource', 'test')),
  constraint script_invocations_trigger_ref_check check (char_length(trigger_ref) <= 100),
  constraint script_invocations_status_check
    check (status in ('running', 'ok', 'error', 'timeout', 'limit', 'refused', 'lost')),
  constraint script_invocations_error_detail_check check (char_length(error_detail) <= 500),
  constraint script_invocations_output_check
    check (output is null or octet_length(output::text) <= 1048576)
);
create index script_invocations_list_idx
  on tenant.script_invocations (tenant_id, script_id, started_at desc, id);
create index script_invocations_time_idx on tenant.script_invocations (tenant_id, started_at);
create index script_invocations_ref_idx
  on tenant.script_invocations (tenant_id, trigger_ref) where trigger_ref is not null;
select tenant_fn.protect('tenant.script_invocations');
