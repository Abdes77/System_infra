-- The intake core (track TIMPS1, step TIMPS1S08b; docs/design/part-40-core.md 5.2): what of a plan
-- a person settled, so that a turn of the model leaves it alone. `plan_settled` holds one entry
-- `{ table, column, by, at }` for each table (`column` null) or column, `by` the user's id and `at` the
-- time in UTC. `intake.plan.save` writes it; a proposal of the rules that is done empties it.
alter table tenant.intake_projects add column plan_settled jsonb not null default '[]';
comment on column tenant.intake_projects.plan_settled is
  'Personal data possible: names columns of the source, which come from the customer''s file, and the user who settled them.';
