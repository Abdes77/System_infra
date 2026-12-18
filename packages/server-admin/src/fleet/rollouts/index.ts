// Rollouts in waves (track T11E, docs/design/part-11.md 2.23): creating and planning
// (autobuild/steps/T11E-contract.md sections 2 and 3), the gate and the alert `rollout_paused`
// (section 4) and the rollout tick (section 5).
export { ROLLOUT_PAUSED_RULE } from './alert.ts';
export {
  GATE_REASONS,
  type GateDeps,
  type GateResult,
  type GateRollout,
  gateOf,
} from './gate.ts';
export {
  type CreateRolloutInput,
  createRollout,
  type GateReason,
  OPEN_ROLLOUT_STATES,
  type PlanRolloutPageOptions,
  type PlanRolloutPageResult,
  planRolloutPage,
  ROLLOUT_COLUMNS,
  ROLLOUT_CONCURRENCY,
  ROLLOUT_NOTE_MAX,
  ROLLOUT_PLAN_PAGE,
  ROLLOUT_SELECTOR_MAX,
  ROLLOUT_WAVE_SIZE_MAX,
  ROLLOUT_WAVES_MAX,
  type Rollout,
  type RolloutConflictReason,
  type RolloutCursor,
  RolloutNotFoundError,
  type RolloutSelector,
  type RolloutState,
  type RolloutTargetSummary,
  rolloutConflict,
  rolloutOf,
  type TargetState,
} from './plan.ts';
export {
  type LeasedRollout,
  leaseRollout,
  ROLLOUT_CRON_BUDGET_MS,
  ROLLOUT_LEASE_EXTRA_MS,
  ROLLOUT_MIN_LEFT_MS,
  ROLLOUT_WORKER_BUDGET_MS,
  ROLLOUT_WORKER_EVERY_MS,
  type RolloutTickContext,
  type RolloutTickOptions,
  type RolloutTickReport,
  type RolloutTickSummary,
  releaseRollout,
  runRolloutTick,
} from './tick.ts';
