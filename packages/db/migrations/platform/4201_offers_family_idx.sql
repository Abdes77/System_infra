-- erp:no-transaction
-- At most one version of an offer is the offered one, whatever its status (4201_offers.sql).
create unique index concurrently if not exists trial_offers_family_offered_key on platform.trial_offers (family) where offered;
