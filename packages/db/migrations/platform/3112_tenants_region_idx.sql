-- erp:no-transaction
-- Serves `platform_api.sweep_region_tenants` (3110): the active tenants of a region, by id.
create index concurrently if not exists tenants_region_status_idx on platform.tenants (region, status, id);
