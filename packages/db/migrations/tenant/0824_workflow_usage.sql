-- Workflow usage (docs/design/part-08.md §3.2): one row per tenant and UTC day counting runs,
-- steps, outside calls and emails of workflows, and the runs skipped by the daily limit or the
-- chain-depth limit. Written with `insert … on conflict (tenant_id, day) do update`.
create table tenant.workflow_usage (
  tenant_id uuid not null,
  day date not null,
  runs int not null default 0,
  steps int not null default 0,
  calls int not null default 0,
  emails int not null default 0,
  skipped_limit int not null default 0,
  skipped_chain int not null default 0,
  primary key (tenant_id, day)
);
select tenant_fn.protect('tenant.workflow_usage');
