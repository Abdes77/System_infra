-- erp:no-transaction
-- One open rollout in waves per template; one-off upgrades (1208_rollouts_one_off.sql) do not count. It takes the
-- place of `rollouts_open_template_idx`, which the next file drops: until then both hold, and no moment is without one.
create unique index concurrently if not exists rollouts_open_waves_idx on platform.rollouts (template_id)
  where state in ('planning', 'ready', 'running', 'paused') and not one_off;
