-- T08E merge-check L1: what a step run counted ahead in `tenant.workflow_usage` (docs/design/
-- part-08.md §2.40). The `callConnector` step reserves its call and the `email` step its messages
-- in the commit that checks the limit, under the lock of today's usage row, so steps running at
-- the same time cannot pass `workflows.callsPerMonth` or `workflows.emailsPerDay`. The step's own
-- commit gives back from the day it reserved on (`usage_reserved_on`, UTC) what it did not use,
-- and sets `usage_reserved` to 0. Additive: existing rows reserved nothing.
alter table tenant.workflow_step_runs
  add column usage_reserved int not null default 0,
  add column usage_reserved_on date,
  add constraint workflow_step_runs_usage_reserved_check check (usage_reserved >= 0);
