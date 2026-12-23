// @erp/server/experiments: what both homes of the tests share, and the home of a tenant's own tests
// (design part 43). Importing it opens no connection and registers no kind.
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
export {
  columnsOf,
  isOpen,
  isTestId,
  openTestOf,
  TEST_COLUMNS,
  type TestRow,
  testRowOf,
} from './row.ts';
export {
  createTenantTest,
  readTenantTest,
  replaceTenantDraft,
  setTenantShares,
  startTenantTest,
  stopTenantTest,
} from './tenant-store.ts';
export { noteTenantUnits } from './tenant-units.ts';
