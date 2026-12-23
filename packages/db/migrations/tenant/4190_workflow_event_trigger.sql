-- A workflow run may be started by an event (docs/design/part-41.md, Q41.2007): the check on
-- `tenant.workflow_runs.trigger_kind` (0820) also takes `event`. The other columns stay as they
-- are: `event` remains the kind of a record change and is null for such a run.
-- Two files, because each file runs in its own transaction. This one swaps the check under the
-- strong lock of `alter table` (ACCESS EXCLUSIVE), which stops readers and writers, so it must
-- hold it for a moment only: with `not valid` the new check counts for every row written from
-- here on and no existing row is read. 4191 reads them, under a lock that lets writers through;
-- a `validate` in this file would read the whole table under the strong lock.
alter table tenant.workflow_runs drop constraint workflow_runs_trigger_kind_check;
alter table tenant.workflow_runs add constraint workflow_runs_trigger_kind_check
  check (trigger_kind in ('record', 'schedule', 'button', 'webhook', 'event'))
  not valid;
