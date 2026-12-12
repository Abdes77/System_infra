-- Workflow approvals (docs/design/part-08.md §3.2): `workflow_approvals` is one row per approval
-- a run's step asked for (its title, whether any or all must approve, its state and due time);
-- `workflow_approval_assignees` is one row per person asked, with their decision and comment.
create table tenant.workflow_approvals (
  tenant_id uuid not null,
  id uuid not null,
  run_id uuid not null,
  step_run_id uuid not null,
  workflow_id uuid not null,
  type_id uuid,
  record_id uuid,
  title jsonb not null,
  mode text not null,
  state text not null default 'open',
  due_at timestamptz,
  escalated_at timestamptz,
  escalate_outbox_id uuid,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  primary key (tenant_id, id),
  constraint workflow_approvals_title_object check (jsonb_typeof(title) = 'object'),
  constraint workflow_approvals_mode_check check (mode in ('any', 'all')),
  constraint workflow_approvals_state_check
    check (state in ('open', 'approved', 'rejected', 'cancelled'))
);
create index workflow_approvals_run_idx on tenant.workflow_approvals (tenant_id, run_id);
create index workflow_approvals_due_idx on tenant.workflow_approvals (tenant_id, state, due_at);
select tenant_fn.protect('tenant.workflow_approvals');

create table tenant.workflow_approval_assignees (
  tenant_id uuid not null,
  approval_id uuid not null,
  user_id uuid not null,
  added_by text not null,
  decision text,
  comment text,
  decided_at timestamptz,
  primary key (tenant_id, approval_id, user_id),
  constraint workflow_approval_assignees_added_by_check check (added_by in ('step', 'escalation')),
  constraint workflow_approval_assignees_decision_check check (decision in ('approve', 'reject')),
  constraint workflow_approval_assignees_comment_length check (char_length(comment) <= 1000)
);
create index workflow_approval_assignees_open_idx on tenant.workflow_approval_assignees (tenant_id, user_id)
  where decision is null;
select tenant_fn.protect('tenant.workflow_approval_assignees');
