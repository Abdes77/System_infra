-- The tables of the job system outside schema `tenant` (docs/design/part-02.md section 3,
-- docs/contracts/tenancy.md §1.4, §1.8). Forced row-level security binds every role, so no role
-- reads `tenant.outbox` across tenants: the transaction that writes an outbox row also writes a
-- pointer into `jobs.due`, and `erp_dispatch` reads and deletes the pointers. A pointer is a
-- hint; the outbox row decides. `erp_dispatch` holds nothing outside `jobs` and `pgboss`.
do $$ begin
  if not exists (select from pg_roles where rolname = 'erp_dispatch') then
    raise exception 'role erp_dispatch is missing: run pnpm db:setup';
  end if;
end $$;

create schema jobs;

-- Pointers: one per outbox row, written in the transaction of that row.
create table jobs.due (
  seq bigint generated always as identity primary key,
  tenant_id uuid not null,
  outbox_id uuid not null,
  topic text not null,
  run_at timestamptz not null default now(),
  tries int not null default 0,
  created_at timestamptz not null default now()
);
create index jobs_due_run_idx on jobs.due (run_at, seq);
alter table jobs.due enable row level security;
alter table jobs.due force row level security;
-- The client role writes pointers of the tenant set for its transaction only, and never one of
-- topic `job.staff.*`: such a pointer starts a job that runs as the admin role.
create policy due_insert on jobs.due for insert to erp_client
  with check (
    tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    and topic not like 'job.staff.%'
  );
-- The admin role, and the migrator (online steps call commitChange as the migrator; it owns the
-- table and is bound by the forced policy), write pointers of the tenant set, any topic.
create policy due_insert_admin on jobs.due for insert to erp_admin, erp_migrator
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
-- The dispatcher reads, moves and deletes the pointers of every tenant.
create policy due_dispatch on jobs.due for all to erp_dispatch using (true) with check (true);

-- Schedules: claimed with one `update ... returning` (design 2.9).
create table jobs.schedules (
  name text primary key,
  job text not null,
  every_seconds int not null check (every_seconds >= 60),
  next_run_at timestamptz not null default now(),
  last_run_at timestamptz,
  updated_at timestamptz not null default now()
);

-- Heartbeats of the workers and of the drain pass (design 2.7).
create table jobs.workers (
  id uuid primary key,
  kind text not null check (kind in ('worker', 'staff', 'drain')),
  queues text[] not null,
  build text,
  started_at timestamptz not null,
  seen_at timestamptz not null
);

-- Final failures, identifiers and a cleaned message only (design 2.11); `id` is the queue job's id.
create table jobs.failures (
  id uuid primary key,
  queue text not null,
  job text not null,
  tenant_id uuid,
  outbox_id uuid,
  attempts int not null,
  code text not null,
  message text not null,
  failed_at timestamptz not null default now(),
  state text not null default 'open' check (state in ('open', 'retried', 'discarded')),
  resolved_at timestamptz,
  resolved_by uuid
);
create index jobs_failures_state_idx on jobs.failures (state, failed_at desc);

-- Grants. The app roles may only insert pointers (never select: the code inserts without
-- `returning`); the dispatcher holds the four verbs on the four tables.
grant usage on schema jobs to erp_client, erp_admin, erp_dispatch;
grant insert on jobs.due to erp_client, erp_admin;
grant select, insert, update, delete on jobs.due, jobs.schedules, jobs.workers, jobs.failures
  to erp_dispatch;

-- The queue's content belongs to the dispatcher. A later migration that adds objects to the
-- queue schema grants them in the same way.
-- pgboss grants: begin
grant usage on schema pgboss to erp_dispatch;
grant select, insert, update, delete on all tables in schema pgboss to erp_dispatch;
grant usage on all sequences in schema pgboss to erp_dispatch;
grant execute on all functions in schema pgboss to erp_dispatch;
-- pgboss grants: end
