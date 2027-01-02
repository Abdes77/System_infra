-- One-off upgrades run as rollouts (track T12H, docs/design/part-12.md 2.30). `upgrades.apply` makes a
-- rollout of the named tenants with one wave, already running, and waits for its targets.
--   rollouts.one_off         such a rollout: it is in no list, pauses for nothing and raises no alert, and
--                            more than one may be open for a template, beside one rollout in waves.
--   rollouts.choices         what staff chose for merged overrides, by tenant id (configuration.md 10.7).
--   rollout_targets.outcome  what `applyUpgrade` answered for the tenant, for the waiting request.
-- `choices` and `outcome` may hold words of a tenant: both are cleared 10 minutes after the rollout ended,
-- as the result of a staff task is, and no procedure answers them from here.
alter table platform.rollouts
  add column one_off boolean not null default false,
  add column choices jsonb;
alter table platform.rollout_targets add column outcome jsonb;
