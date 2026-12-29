-- erp:no-transaction
-- Serves the reads of the posted entries in the order they were posted, page by page, before a
-- closed account is deleted (`packages/server-admin/src/lifecycle/documents.ts`), as 1518 does for
-- the invoices: the deletion keeps the posted documents of every document table of the registry.
create index concurrently if not exists rt_ledger_entry_posted_idx
  on tenant.rt_ledger_entry (tenant_id, posted_at, id) where status <> 'draft';
