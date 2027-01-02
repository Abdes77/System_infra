-- erp:no-transaction
-- A plan has one offer for whoever names no code: unique among the versions a new visitor gets
-- (4201_offers.sql).
create unique index concurrently if not exists trial_offers_plan_offered_key on platform.trial_offers (plan_key) where scope = 'plan' and status = 'active' and offered;
