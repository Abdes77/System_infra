-- erp:no-transaction
-- Serves the staff tenant list sorted by name (keyset paging on lower(name), id).
create index concurrently tenants_name_idx on platform.tenants (lower(name), id);
