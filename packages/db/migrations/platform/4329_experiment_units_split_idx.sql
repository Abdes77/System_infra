-- erp:no-transaction
-- KTB 4 (docs/design/part-43.md, step TAB3S09c): the first units of a stage by the time they came, with
-- their versions, for the split counts (`newCounts` in packages/server-admin/src/experiments/report.ts).
-- Without it each count reads every unit of the stage in the table and sorts them on the disk, and the
-- first verdicts of 200 tests take 13 ticks. `platform.experiment_units` exists and may hold rows, so the
-- index is built concurrently, outside a transaction.
create index concurrently if not exists experiment_units_split_idx on platform.experiment_units (test_id, stage, seen_at, unit) include (version) where counted;
