-- erp:no-transaction
-- One website per host and tenant (track TWS11); with 4547 in place of `knowledge_sources_host_idx`.
create unique index concurrently if not exists knowledge_sources_website_idx on tenant.knowledge_sources (tenant_id, host) where kind = 'website';
