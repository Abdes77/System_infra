// The copy engine of a tenant move (docs/design/part-30.md 2.18 to 2.21, 4.4), exported as
// `@erp/db/copy`; `runMove` puts its parts together. It works on connections of the migrator, which
// open.ts opens (`replayGenerated` opens its own by the migrator's URLs), so only `tools/` and tests import it
// (rule `db-copy-only-tools` of `.dependency-cruiser.cjs`); no app holds such a connection.
export {
  type CopyProgress,
  type CopyTenantOptions,
  copyTenant,
  type Throttle,
} from './bulk.ts';
export {
  catchUpRound,
  enough,
  type RoundOptions,
  type RoundResult,
  readHorizon,
} from './catchup.ts';
export {
  GeneratedFailedError,
  type ReplayGeneratedCopyOptions,
  replayGenerated,
} from './generated.ts';
export {
  type HookedMove,
  type MoveHook,
  type MoveHookContext,
  moveHooks,
  registerMoveHook,
} from './hooks.ts';
export {
  type HostingRow,
  type HostingState,
  readHosting,
  type SetHostingOptions,
  setHosting,
  WindowLockError,
} from './hosting.ts';
export { LostMoveError } from './lost.ts';
export {
  abortMove,
  endLostMove,
  type Move,
  type MoveDeps,
  type MoveLimits,
  type MoveRefusal,
  type MoveRun,
  type MoveSides,
  type MoveStep,
  runMove,
} from './move.ts';
export { type OpenCopySide, openCopySide } from './open.ts';
export {
  type EstimateWindowOptions,
  estimateWindow,
  measureTenant,
  type PlanOptions,
  type TableSize,
  type TenantSize,
  type WindowEstimate,
} from './plan.ts';
export {
  type CatalogTable,
  catalogTables,
  comparePolicies,
  MOVE_POLICIES,
  type MovePolicy,
  policyOf,
  type TableName,
  WHOLE_MAX_ROWS,
} from './policies.ts';
export {
  databaseRefusals,
  type MovePreflightOptions,
  movePreflight,
  type Refusal,
  type RefusalCode,
} from './preflight.ts';
export {
  type EmptyTenantOptions,
  emptyTenant,
  type MoveSafetyCode,
  MoveSafetyError,
} from './purge.ts';
export { type ReportingCopySight, reportingCopySees } from './reporting-copy.ts';
export {
  loadMove,
  MoveBusyError,
  type MoveFields,
  type MoveRow,
  MoveStateError,
  saveCursor,
  saveError,
  saveStats,
  setState,
} from './rows.ts';
export { type CopySide, readTenant, writeTenant } from './session.ts';
export {
  type TableBuckets,
  type TableCheck,
  type VerifyAndRepairOptions,
  type VerifyResult,
  type VerifyTenantOptions,
  verifyAndRepair,
  verifyTenant,
} from './verify.ts';
