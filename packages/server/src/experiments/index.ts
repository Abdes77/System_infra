// @erp/server/experiments: what both homes of the tests share, and the home of a tenant's own tests
// (design part 43). Importing it opens no connection and registers no kind.
export { type By, byOfActor } from './by.ts';
export { ExperimentError } from './errors.ts';
export { type GateAnswer, type GateTest, stageGate, startGate } from './gates.ts';
export { resendIndexRows } from './index-row.ts';
export { textInUse } from './kinds/text-in-use.ts';
export {
  BUILT_IN_REF,
  builtInSum,
  builtInTexts,
  faultsOfTexts,
  forbiddenIn,
  marksOf,
  speaks,
  TEXT_GROUPS,
  TEXT_KIND,
  TEXT_LIMITS,
  type TextContent,
  type TextFault,
  type TextFaultCode,
  type TextGroup,
  textFacts,
  textGroup,
  textVersion,
} from './kinds/text-rules.ts';
export {
  defineTestKind,
  type Facts,
  type FactValue,
  type Family,
  type LimitSpec,
  type Proposer,
  type Reader,
  type TestKind,
  testKind,
  testKinds,
} from './kinds.ts';
export {
  type Confirm,
  createMove,
  type Move,
  type MoveEvent,
  replaceMove,
  sharesMove,
  sharesQuestion,
  startMove,
  startQuestion,
  stopMove,
} from './moves.ts';
export { type OpenTests, openTenantTests, openTest, openTests } from './open.ts';
export {
  columnsOf,
  isOpen,
  isTestId,
  openTestOf,
  TEST_COLUMNS,
  type TestRow,
  testRowOf,
} from './row.ts';
export { commitStaffRead, STAFF_READ_ACTION } from './staff-read.ts';
export { purgeTenantUnits } from './steps/purge-units.ts';
export {
  createTenantTest,
  readTenantTest,
  replaceTenantDraft,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
} from './tenant-store.ts';
export {
  EXPERIMENTS_TENANT_TICK_JOB,
  registerExperimentsTenantTickJob,
  TENANT_TICK_STEPS,
  type TenantTickStep,
} from './tenant-tick.ts';
export { noteTenantUnits } from './tenant-units.ts';
export { oldUnitsBefore, removeUnits, TESTS_SLICE, type TenantWork, tenantWork } from './work.ts';
