-- The intake core (track TIMPS1, step TIMPS1S10a; docs/design/part-40-core.md 5.4): when the daily
-- sweep last sent the event of a run that stood still. Every progress of the run clears it, so a
-- run that has it was asked and has not moved since: only then may the sweep end it as `stalled`.
alter table tenant.intake_runs add column asked_at timestamptz;
