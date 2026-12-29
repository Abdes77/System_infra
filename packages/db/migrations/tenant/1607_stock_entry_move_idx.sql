-- erp:no-transaction
-- The entries of one move, over the live rows only (`1606` dropped the one over all rows). An entry
-- is never deleted, so the condition leaves no row out.
create index concurrently if not exists rt_stock_entry_move_idx
  on tenant.rt_stock_entry (tenant_id, move_id) where deleted_at is null;
