// @erp/server/experiments: what both homes of the tests share, and the home of a tenant's own tests
// (design part 43). Importing it opens no connection and registers no kind.
export type { Facts, FactValue, LimitSpec } from '@erp/experiment-rules';
export { costOf } from '../ai/prices.ts';
export { routeOf } from '../ai/route.ts';
export { unstorableText } from '../storable-text.ts';
export {
  type ApplyFns,
  type ApplyInput,
  type ApplyRecord,
  type ApplyRegistry,
  type ApplyRows,
  allowApply,
  allowUndo,
  applyReason,
  applyRegistry,
  type EndOfUse,
  endOfTest,
  endOverHand,
  type NewApply,
  putIntoUse,
  takeBackNoted,
  type UndoMark,
  verdictSource,
} from './apply-fns.ts';
export { armFor } from './arm.ts';
export {
  type BaselineFigures,
  type ForecastGoal,
  figuresOfSample,
  figuresOfTotals,
  figuresWithoutPayers,
  forecastInputOf,
  forecastOf,
  type StoredForecast,
} from './baseline.ts';
export { type By, byOfActor, type SystemOrigin } from './by.ts';
export { minorDigits } from './digits.ts';
export { ExperimentError, hasMovedOn } from './errors.ts';
export { tenantFiguresStep, tickTenantTest } from './figures.ts';
export {
  areConfirmed,
  type Confirm,
  type GateAnswer,
  type GateRun,
  type GateTest,
  isAsShown,
  isInUse,
  stageGate,
  startGate,
  whatToConfirm,
  withConfirmation,
} from './gates.ts';
export {
  isRevenueGoal,
  measurePaid,
  measureRevenue,
  measureSignedUp,
  paidGoal,
  revenueGoal,
  signedUpGoal,
} from './goals/revenue.ts';
export type { Arm } from './guard-run.ts';
export { resendIndexRows } from './index-row.ts';
export {
  defineTestKind,
  type Family,
  inSoftwareTest,
  type Proposer,
  type Reader,
  type TestKind,
  testKind,
  testKinds,
} from './kinds.ts';
export { lockSubject, mustBeAbout } from './locks.ts';
export {
  addsOfSlice,
  askKind,
  measuredKinds,
  measuringKind,
  type SettledUnit,
  SLICE_UNIT_COLUMNS,
  type SliceUnit,
  settleUnits,
  sliceUnitOf,
} from './measure.ts';
export {
  createMove,
  declineMove,
  dropMove,
  gateTestOf,
  isFinished,
  kindOfHome,
  type Move,
  type MoveEvent,
  recheckedMove,
  replaceMove,
  returnWantedMove,
  sharesMove,
  sharesQuestion,
  startMove,
  startQuestion,
  stopMove,
  UNDO_BLOCKED,
  WATCHED,
  waitMove,
  watchedUntil,
  watchNote,
} from './moves.ts';
export {
  forgetOpenTests,
  type OpenTests,
  openTenantTests,
  openTest,
  openTests,
} from './open.ts';
export { limitsOf, modeKeyOf, type Policy, policyFrom, policyOf, tenantOff } from './policy.ts';
export { type AskAnswer, type AskInput, askProposal } from './propose/ask.ts';
export { proposalHash } from './propose/hash.ts';
export {
  forecastOfPast,
  type PastCode,
  type PastFigures,
  type PastWindow,
  pastFigures,
  pastWindow,
} from './propose/past.ts';
export {
  type EarlierTest,
  proposePrompt,
  type ShownForecast,
  type ShownLimit,
} from './propose/prompt.ts';
export {
  ASK_AGAIN_MS,
  badGoalKeys,
  closingDetail,
  GIVE_UP_MS,
  goalOrder,
  missingResults,
  OWN_SOURCE,
  type Reading,
  type ReadingInput,
  readingOf,
  reportFrom,
  SLICE,
  settle,
  sizesToKeep,
  type TestReport,
  type TotalRow,
  verdictChanged,
  verdictInputOf,
  verdictMarks,
} from './reading.ts';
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
export { draftForecast, startForecast } from './start-forecast.ts';
export { purgeTenantUnits } from './steps/purge-units.ts';
export { type RecheckHome, recheckTests } from './steps/recheck.ts';
export {
  countsToKeep,
  type FiguresColumns,
  type FiguresEvent,
  type FiguresPlan,
  figuresPlan,
  refusedReading,
  resultReading,
  type SplitCounts,
  type StoredFigures,
  splitCountsOf,
  storedFiguresOf,
  storedReport,
  type ToldFigures,
  toldFigures,
} from './stored-figures.ts';
export {
  applyTenantVersion,
  declineTenantTest,
  endTenantApplied,
  registerTenantApply,
  undoTenantApply,
  waitTenantTest,
} from './tenant-apply.ts';
export { tenantArmFor, tenantArmsFor } from './tenant-arm.ts';
export {
  askedGoal,
  BASELINE_DAYS,
  type BaselineOptions,
  baselineSince,
  type EndedTotals,
  figuresOfEnded,
  sameGoal,
  tenantBaselineOf,
  unitDays,
} from './tenant-baseline.ts';
export { dueTenantTests, measureTenantSlice } from './tenant-measure.ts';
export {
  keepTenantVerdict,
  openTenantForVerdict,
  tenantFiguresOf,
  tenantReportAndFigures,
  tenantReportOf,
  tenantResultInput,
} from './tenant-report.ts';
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
export { tenantVerdictOfTest } from './tenant-verdict.ts';
export { tellBlocked, tellBlockedEnds, watchTenantTest } from './tenant-watch.ts';
export { checkTotals, type PutTotals, putTenantTotals, storedTotals } from './totals.ts';
export { reportTouch, type Touch } from './touch.ts';
export {
  BY_FIGURES,
  CHANGED_MEANWHILE,
  type CodedEvent,
  type CountedTouch,
  eventsLike,
  type Looked,
  lookAtTest,
  moveInputOf,
  type NotedEvent,
  noteAfter,
  stateSince,
  switchNoteOf,
  WATCHED_EVENTS,
  type Watched,
  type WatchMoves,
} from './watch-input.ts';
export { oldUnitsBefore, removeUnits, TESTS_SLICE, type TenantWork, tenantWork } from './work.ts';
