-- erp:no-transaction
-- The signups of one offer, for `trials.offers.figures` with `families` (TOF3S01, Q42.302).
create index concurrently if not exists signups_trial_offer_id_idx on platform.signups (trial_offer_id);
