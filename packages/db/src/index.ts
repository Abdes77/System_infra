// @erp/db. This file holds the contract of docs/contracts/tenancy.md: implementations live in
// their own files and are re-exported from here.

export {
  type ClaimResult,
  COMMAND_ID,
  COMMAND_LOG_DAYS,
  COMMAND_SWEEP_BATCH,
  type CommandClaim,
  type CommandObject,
  type CommandResult,
  claimCommand,
  completeCommand,
  sweepCommands,
} from './command-log.ts';
export * from './contract.ts';
export { currentDbRole, setDbRole } from './db-role.ts';
export {
  type ApplyGeneratedOptions,
  type ApplyGeneratedResult,
  applyGeneratedMigrations,
  GeneratedApplyError,
} from './generated/apply.ts';
export {
  COLUMN_KINDS,
  type ColumnKind,
  fieldColumn,
  GENERATED_TABLE_PATTERN,
  GeneratedPlanError,
  type GeneratedPlanErrorCode,
  generatedTableName,
  parseTypeTablePlan,
  planHash,
  type TypeTablePlan,
  typeTablePlanSchema,
} from './generated/plan.ts';
export {
  type BaseColumn,
  checkRenderedSql,
  type GeneratedMigrationKind,
  type RenderedMigration,
  renderColumns,
  renderCreate,
  renderIndex,
  renderParity,
} from './generated/render.ts';
export {
  GeneratedReplayError,
  type ReplayGeneratedOptions,
  type ReplayGeneratedResult,
  replayGeneratedMigrations,
} from './generated/replay.ts';
export {
  type IsolationDefect,
  type IsolationDefectCode,
  type IsolationProbeOptions,
  type IsolationReport,
  probeIsolation,
} from './isolation-probe.ts';
export { processOutbox } from './outbox.ts';
export { type AuthDb, authDb, pingDb, platformApi } from './platform-api.ts';
export { isReservedSubdomain, RESERVED_SUBDOMAINS } from './reserved-subdomains.ts';
export { normaliseHost, resolveTenant } from './resolve-tenant.ts';
export { RESTORE_SWAP_SQL, restoreStageClear, restoreStagePut } from './restore.ts';
export { assertSafeDbRole } from './role-safety.ts';
export {
  closeSnapshot,
  registerSnapshotHostSuffix,
  SnapshotError,
  type SnapshotErrorCode,
  type SnapshotOverride,
  snapshotPlatformDb,
  snapshotTenantDb,
} from './snapshot.ts';
export {
  currentTenantStorage,
  getTenantDb,
  purgeTenantData,
  setTransactionLimitMs,
} from './tenant-db.ts';
export {
  type RestoreKind,
  TENANT_TABLES,
  type TenantTableInfo,
  TRANSIENT_TABLES,
  tenantTableIssues,
} from './tenant-tables.ts';
export {
  commitChange,
  type EventDoneOptions,
  failEvent,
  markEventDone,
  recordEventDone,
  registerPreCommitCheck,
  settleEvents,
  writeEvent,
  writePointer,
} from './write-path.ts';
