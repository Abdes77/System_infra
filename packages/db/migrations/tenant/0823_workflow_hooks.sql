-- Workflow hooks (docs/design/part-08.md §3.2): `workflow_hooks` is one row per incoming-call
-- address of a workflow, its signing secret sealed in `secret_box`; `workflow_hook_receipts`
-- keeps the digest of each signature received, so a replayed call is refused.
create table tenant.workflow_hooks (
  tenant_id uuid not null,
  id uuid not null,
  workflow_id uuid not null,
  secret_box jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid,
  rotated_at timestamptz,
  disabled_at timestamptz,
  primary key (tenant_id, id)
);
create index workflow_hooks_workflow_idx on tenant.workflow_hooks (tenant_id, workflow_id);
select tenant_fn.protect('tenant.workflow_hooks');

create table tenant.workflow_hook_receipts (
  tenant_id uuid not null,
  hook_id uuid not null,
  digest text not null,
  received_at timestamptz not null default now(),
  run_id uuid,
  primary key (tenant_id, hook_id, digest)
);
create index workflow_hook_receipts_received_idx
  on tenant.workflow_hook_receipts (tenant_id, hook_id, received_at);
select tenant_fn.protect('tenant.workflow_hook_receipts');
