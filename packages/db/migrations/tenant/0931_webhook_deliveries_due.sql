-- erp:no-transaction
-- The queued deliveries of a tenant in the order they are due: what the daily `webhooks.cleanup`
-- reads 200 at a time to find the stuck ones. Without it every batch read all deliveries of the
-- tenant (90 days of them) and sorted the queued ones. The table exists, so the index is built
-- concurrently, outside a transaction.
create index concurrently if not exists webhook_deliveries_due_idx
  on tenant.webhook_deliveries (tenant_id, next_at, id) where status = 'queued';
