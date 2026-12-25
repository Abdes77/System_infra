-- erp:no-transaction
-- KTB 4 (docs/design/part-43.md, step TAB2S11b): the units of a platform test, counted by stage and
-- settled goals for every verdict, without reading the table (`FIGURES` in
-- packages/server-admin/src/experiments/report.ts). `platform.experiment_units` exists and may hold
-- rows, so the index is built concurrently, outside a transaction.
create index concurrently if not exists experiment_units_count_idx on platform.experiment_units (test_id, stage, goals_done) include (seen_at, due_at) where counted;
