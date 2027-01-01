-- erp:no-transaction
-- The notes of a closing in the log of the staff, the newest of a workspace first, for
-- `platform.billing_closing_waits` (5997_closing_end.sql), which the sweeps ask. The log exists and holds rows, so
-- the index is built concurrently, outside a transaction; until it is there the same rows are found without it.
create index concurrently if not exists staff_audit_closing_end_idx on platform.staff_audit (target, at desc, id desc)
  where action in ('billing.closing_end', 'billing.closing_end_settled');
