-- erp:no-transaction
-- The undo of a load (track TIMPS2, docs/design/part-40-core.md 5.6): it asks the ledger by record,
-- for the later writes of another load. `tenant.intake_writes` exists and holds rows, so the index
-- is built concurrently, outside a transaction, in a file of its own.
create index concurrently if not exists intake_writes_record_idx
  on tenant.intake_writes (tenant_id, type_id, record_id);
