-- erp:no-transaction
-- A code belongs to one offer: unique among the versions a new visitor gets (4201_offers.sql).
create unique index concurrently if not exists trial_offers_code_offered_key on platform.trial_offers (code) where status = 'active' and offered;
