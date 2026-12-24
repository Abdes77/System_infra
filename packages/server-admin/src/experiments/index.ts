// The tests about things of the platform (design part 43, 7.4).
export {
  applyVersion,
  declineWinner,
  endApplied,
  registerPlatformApply,
  undoApply,
  waitForStaff,
} from './apply.ts';
export { closeTenantTests } from './close.ts';
export {
  type KindPolicyRow,
  type LimitHistoryRow,
  limitHistory,
  listKinds,
  policyIn,
  saveLimits,
  setMode,
} from './policy.ts';
export { noteStaffRead } from './staff-read.ts';
export {
  createPlatformTest,
  readPlatformTest,
  replacePlatformDraft,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
} from './store.ts';
export { experimentsPart, PLATFORM_TICK_STEPS, type PlatformTickStep } from './tick.ts';
export { verdictOfTest } from './verdict.ts';
export { watchPlatformTest } from './watch.ts';
