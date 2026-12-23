-- The second half of 4190, in a file and so in a transaction of its own: `validate constraint`
-- reads the whole of `tenant.workflow_runs` under SHARE UPDATE EXCLUSIVE, a lock that lets
-- everybody read, insert and update meanwhile, however large the table is. The strong lock of
-- 4190 was given back when that file ended. Between the two files the check already holds for
-- every new row, and a run that stopped there goes on with this file.
alter table tenant.workflow_runs validate constraint workflow_runs_trigger_kind_check;
