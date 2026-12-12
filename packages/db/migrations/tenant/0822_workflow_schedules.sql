-- Workflow schedules (docs/design/part-08.md §3.2): one row per workflow with a schedule trigger,
-- armed for the object's `rev`; `next_at` is the next firing and `outbox_id` the queued job.
create table tenant.workflow_schedules (
  tenant_id uuid not null,
  workflow_id uuid not null,
  rev int not null,
  spec jsonb not null,
  next_at timestamptz not null,
  outbox_id uuid,
  last_fired_at timestamptz,
  primary key (tenant_id, workflow_id)
);
select tenant_fn.protect('tenant.workflow_schedules');
