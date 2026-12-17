-- A track's re-creation that knows only its own value (the unified inbox, TINB2). Merged after
-- 3723 was applied, the migrator applies it last and it drops five sources.
alter table tenant.connector_calls drop constraint connector_calls_source_check;
alter table tenant.connector_calls add constraint connector_calls_source_check
  check (source in ('test', 'workflow', 'inbox')) not valid;
alter table tenant.connector_calls validate constraint connector_calls_source_check;
