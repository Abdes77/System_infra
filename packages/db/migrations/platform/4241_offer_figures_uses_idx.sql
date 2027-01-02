-- erp:no-transaction
-- The companies that used one offer, for `trials.offers.figures` with `families` (TOF3S01, Q42.302).
create index concurrently if not exists trial_uses_offer_id_tenant_id_idx on platform.trial_uses (offer_id, tenant_id);
