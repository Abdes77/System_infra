-- A call a sync rule makes is recorded with source `integrations` (autobuild/SPEC.md Q37.75). The
-- check lists every source known: `inbox` is TINB2's (its 3612 sorts before this file on a new
-- database, so this file keeps it). The new check is added `not valid` and then validated, as
-- the brief asks: every old row ('test' or 'workflow') stays valid. The runner wraps the file in
-- one transaction, so no moment exists without a check; the validation scans `connector_calls`,
-- which the cleanup job of part 8 keeps short.
alter table tenant.connector_calls
  drop constraint connector_calls_source_check,
  add constraint connector_calls_source_check
    check (source in ('test', 'workflow', 'inbox', 'integrations')) not valid;
alter table tenant.connector_calls validate constraint connector_calls_source_check;
