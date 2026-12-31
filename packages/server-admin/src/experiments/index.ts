// The tests about things of the platform (design part 43, 7.4).
export {
  applyVersion,
  declineWinner,
  endApplied,
  registerPlatformApply,
  undoApply,
  waitForStaff,
} from './apply.ts';
export { baselineOf } from './baseline.ts';
export { closeTenantTests } from './close.ts';
export { dueUnitsStep, figuresMissingRule, verdictsStep } from './figures.ts';
export { dueTests, measurePlatformSlice } from './measure.ts';
export {
  type KindPolicyRow,
  type LimitHistoryRow,
  limitHistory,
  listKinds,
  policyIn,
  saveLimits,
  setMode,
} from './policy.ts';
export {
  chooseSubjects,
  chooseToday,
  factsOf,
  mayAsk,
  mayEnter,
  type NotNow,
  type SubjectFacts,
} from './propose/choose.ts';
export {
  type ProposalTickOptions,
  type ProposalTickResult,
  runProposalTick,
  startProposalRunner,
} from './propose/runner.ts';
export {
  figuresOf,
  keepVerdict,
  openForVerdict,
  platformResultInput,
  reportAndFigures,
  reportOf,
} from './report.ts';
export { noteStaffRead } from './staff-read.ts';
export {
  createPlatformTest,
  forecastAhead,
  readPlatformTest,
  replacePlatformDraft,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
} from './store.ts';
export { experimentsPart, PLATFORM_TICK_STEPS, type PlatformTickStep } from './tick.ts';
export { putPlatformTotals } from './totals.ts';
export { verdictOfTest } from './verdict.ts';
export { watchPlatformTest } from './watch.ts';
