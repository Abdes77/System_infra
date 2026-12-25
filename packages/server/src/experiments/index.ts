// @erp/server/experiments: what both homes of the tests share, and the home of a tenant's own tests
// (design part 43). Importing it opens no connection and registers no kind.
export { costOf } from '../ai/prices.ts';
export { routeOf } from '../ai/route.ts';
export { unstorableText } from '../storable-text.ts';
export { type By, byOfActor } from './by.ts';
export { ExperimentError } from './errors.ts';
export { type GateAnswer, type GateTest, stageGate, startGate } from './gates.ts';
export { resendIndexRows } from './index-row.ts';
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
export { type AskAnswer, type AskInput, askProposal } from './propose/ask.ts';
export { proposalHash } from './propose/hash.ts';
export {
  type EarlierTest,
  proposePrompt,
  type ShownForecast,
  type ShownLimit,
} from './propose/prompt.ts';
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
  mustBeAllowed,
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
