-- The record of each call a connection made (docs/design/part-08.md §3.1): who caused it (a test
-- from the editor or a workflow step), where it went and how it ended. `path` keeps the
-- placeholders and no query, so no value of a record or a secret is stored here. Old rows are
-- deleted by the cleanup job of part 8.
create table tenant.connector_calls (
  tenant_id uuid not null,
  id uuid not null,
  connection_id uuid not null,
  source text not null,
  run_id uuid,
  step_run_id uuid,
  method text not null,
  host text not null,
  path text not null,
  status int,
  error_code text,
  duration_ms int not null,
  request_bytes int not null default 0,
  response_bytes int not null default 0,
  at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint connector_calls_source_check check (source in ('test', 'workflow')),
  constraint connector_calls_path_length check (char_length(path) <= 500)
);
create index connector_calls_connection_idx on tenant.connector_calls (tenant_id, connection_id, at desc);
create index connector_calls_at_idx on tenant.connector_calls (tenant_id, at);
create index connector_calls_run_idx on tenant.connector_calls (tenant_id, run_id) where run_id is not null;
select tenant_fn.protect('tenant.connector_calls');
