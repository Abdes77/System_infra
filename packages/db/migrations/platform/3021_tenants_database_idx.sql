-- erp:no-transaction
-- Serves the tenants of one database: `platform_api.database_tenants` (migration 3022, keyset paging on id) and counts per database.
create index concurrently if not exists tenants_database_idx on platform.tenants (database_id, status, id);
