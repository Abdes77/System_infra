-- erp:no-transaction
-- One source per public page and tenant (track TWS11): two pages may stand on one host.
create unique index concurrently if not exists knowledge_sources_public_idx on tenant.knowledge_sources (tenant_id, url) where kind = 'public_page';
