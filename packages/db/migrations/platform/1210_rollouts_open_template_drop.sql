-- erp:no-transaction
-- The index that let a template have one open rollout of any kind; `rollouts_open_waves_idx` stands in its place.
drop index concurrently if exists platform.rollouts_open_template_idx;
