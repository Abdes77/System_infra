-- Meeting scheduling (track TSCH, docs/DECISIONS.md "TSCH (plan, review round 1)"): the record of
-- a connector call gains the source `schedule` (the Calendly calls of TSCHS06). The migrator
-- applies every file not yet applied in file order, so this re-creation holds the full union of
-- every value a planned track uses: `test`, `workflow` (0801, T08A), `datasource`, `import`,
-- `script` (T09F), `inbox` (TINB2), `integrations` (TINT) and `schedule`. Every later file that
-- re-creates the check must hold the union too; `tools/checks/connector-call-sources.mjs` fails
-- when one does not. Existing rows are checked by `validate` without blocking writes.
alter table tenant.connector_calls drop constraint connector_calls_source_check;
alter table tenant.connector_calls add constraint connector_calls_source_check
  check (source in ('test', 'workflow', 'datasource', 'import', 'script', 'inbox', 'integrations', 'schedule'))
  not valid;
alter table tenant.connector_calls validate constraint connector_calls_source_check;
