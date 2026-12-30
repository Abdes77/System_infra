// The tests about things of the platform (design part 43, 7.4).
export { baselineOf } from './baseline.ts';
export { closeTenantTests } from './close.ts';
export { dueUnitsStep, figuresMissingRule, verdictsStep } from './figures.ts';
export { dueTests, measurePlatformSlice } from './measure.ts';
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
  readPlatformTest,
  replacePlatformDraft,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
} from './store.ts';
export { experimentsPart, PLATFORM_TICK_STEPS, type PlatformTickStep } from './tick.ts';
export { putPlatformTotals } from './totals.ts';
