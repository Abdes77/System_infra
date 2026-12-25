-- erp:no-transaction
-- Meeting scheduling (track TSCH2, Q37.51 and Q37.58): the caller's live bookings, read under the
-- booking lock. `tenant.schedule_holds` exists and holds rows, so the index is built
-- concurrently, outside a transaction, in a file of its own.
create index concurrently if not exists schedule_holds_caller_idx
  on tenant.schedule_holds (tenant_id, caller_kind, caller_key, ends_at)
  where caller_key is not null and state <> 'cancelled';
