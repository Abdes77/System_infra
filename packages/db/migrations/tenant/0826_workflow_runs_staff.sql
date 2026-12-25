-- Repair F4 of the chain F review (docs/DECISIONS.md, 25 December 2026): a workflow run started
-- from a support session (a record the session changed, or a button it pressed) keeps the staff
-- member's id beside `started_by`, so a run that acts as the person who started it
-- (`principal_kind = 'user'`) writes with it, as the session's own requests do. Null: no support
-- session (every row before this file, every schedule and incoming call). No index, no default,
-- nothing to fill.
alter table tenant.workflow_runs add column if not exists started_by_staff uuid;
