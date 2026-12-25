-- The intake core (track TIMPS1, step TIMPS1S08a; docs/design/part-40-core.md 5.2 with
-- autobuild/CORRECTIONS.md, line 6): the rules propose a plan in a job of their own, a new kind of
-- run. `plan_checks` holds the columns of the plan a person should look at, `{ table, column, code }`
-- each; a new proposal and a new collect empty it, as they do `plan_to_ask`.
alter table tenant.intake_runs drop constraint intake_runs_kind_check;
alter table tenant.intake_runs add constraint intake_runs_kind_check check (
  kind in ('collect', 'preview', 'load', 'changes', 'undo', 'extract', 'people', 'files', 'propose')
);
alter table tenant.intake_projects add column plan_checks jsonb not null default '[]';
comment on column tenant.intake_projects.plan_checks is
  'Personal data possible: names columns of the source, which come from the customer''s file.';
