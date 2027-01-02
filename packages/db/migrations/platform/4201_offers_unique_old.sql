-- The uniqueness of before (0640) goes, now that `trial_offers_code_offered_key` and
-- `trial_offers_plan_offered_key` are there: an older version of an offer keeps its code and its plan.
alter table platform.trial_offers drop constraint trial_offers_code_key;
drop index platform.trial_offers_plan_active_key;
