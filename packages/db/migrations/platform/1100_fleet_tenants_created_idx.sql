-- erp:no-transaction
-- Serves the staff tenant list in its default order (keyset paging on created_at desc, id desc).
create index concurrently tenants_created_idx on platform.tenants (created_at desc, id desc);
