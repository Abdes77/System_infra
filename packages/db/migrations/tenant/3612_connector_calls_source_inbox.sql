-- Unified inbox (track TINB2, docs/design/part-36.md 4.3): a connector call may now be caused by
-- the inbox (a channel sending or syncing through its connection), the additive widening part 8's
-- design 10.1 foresaw. The check is replaced in this file's one transaction; every old row
-- (`test`, `workflow`) stays valid.
alter table tenant.connector_calls drop constraint connector_calls_source_check;
alter table tenant.connector_calls add constraint connector_calls_source_check
  check (source in ('test', 'workflow', 'inbox'));
