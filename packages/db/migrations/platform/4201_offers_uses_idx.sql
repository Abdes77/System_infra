-- erp:no-transaction
-- The uses of one company, which `tenant_take_offer` (4201_offers.sql) looks up while it holds locks.
create index concurrently if not exists trial_uses_tenant_id_idx on platform.trial_uses (tenant_id);
