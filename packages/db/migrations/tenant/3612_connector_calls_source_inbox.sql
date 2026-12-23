-- Unified inbox (track TINB2, docs/design/part-36.md 4.3): a connector call may now be caused by
-- the inbox (a channel sending or syncing through its connection), the additive widening part 8's
-- design 10.1 foresaw. The migrator applies every file not yet applied, whatever its number: on a
-- fresh database 3723 (track TSCH) runs after this file, on a hosted one it ran before, so this
-- re-creation holds the same full union as 3723 and either may run last;
-- `tools/checks/connector-call-sources.mjs` fails when a file that re-creates the check leaves a
-- value out. Every old row stays valid; `validate` checks them without blocking writes.
alter table tenant.connector_calls drop constraint connector_calls_source_check;
alter table tenant.connector_calls add constraint connector_calls_source_check
  check (source in ('test', 'workflow', 'datasource', 'import', 'script', 'inbox', 'integrations', 'schedule'))
  not valid;
alter table tenant.connector_calls validate constraint connector_calls_source_check;
