-- erp:no-transaction
-- The trials without a card by their last day, for the pages of `trials.running` (TOF3S01, Q42.301).
create index concurrently if not exists tenant_billing_trial_ends_at_idx on platform.tenant_billing (trial_ends_at, tenant_id) where trial_ends_at is not null;
