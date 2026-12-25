-- erp:no-transaction
-- Serves the reads of the posted documents in the order they were posted, page by page, before a
-- closed account is deleted (`packages/server-admin/src/lifecycle/documents.ts`).
create index concurrently if not exists rt_invoice_posted_idx
  on tenant.rt_invoice (tenant_id, posted_at, id) where status <> 'draft';
