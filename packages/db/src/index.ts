// @erp/db. This file holds the contract of docs/contracts/tenancy.md: implementations live in
// their own files and are re-exported from here.

export {
  bumpFeedEpoch,
  expireFeed,
  FEED_ROW_LIMIT,
  type FeedRead,
  type FeedRow,
  readChanges,
  readFeedHeads,
  tenantDatabaseIds,
} from './change-feed.ts';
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
// The owner run of the dated parts (`maintainDatedParts`) is not exported: app processes hold no
// migrator URL; owner code imports `./dated-parts.ts` by path (T11AS02a).
export {
  type DatedPartAction,
  type DatedPartStatus,
  type DatedPartsOptions,
  datedPartsDatabaseIds,
  datedPartsStatus,
} from './dated-parts.ts';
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
// The switch of the audit log (`switchLogs` of `./logs-switch.ts`, T11AS07) is not exported either:
// it runs as the migrator from the online step `1150_logs_switch` and `pnpm db:logs` only.
// T11AS03 (part 11, 4.1): the one seam that knows the four log tables; the test seams of the
// flag (`forceLogFlag`, `setLogFlagClock`) are reached through `@erp/db/testing` only.
export {
  AUDIT_LOG_SOURCE,
  AUDIT_TABLES,
  type AuditTable,
  type DatedPartsReport,
  type DatedPartsTableReport,
  type DatedPartsWarning,
  datedPartsReport,
  LOG_FLAG_CACHE_MS,
  type LogFlag,
  type LogSweepCounts,
  type LogSweepOptions,
  type LogTables,
  type LogTx,
  logTables,
  OUTBOX_SOURCE,
  OUTBOX_TABLES,
  type OutboxRow,
  type OutboxRowSet,
  type OutboxTable,
  outboxRow,
  resetLogFlagCache,
  SWEEP_JOBS_DONE_DAYS,
  SWEEP_OUTBOX_DAYS,
  settleOutboxRows,
  sweepOldLogs,
  updateOutboxRow,
} from './logs.ts';
export { processOutbox } from './outbox.ts';
export {
  type AuthDb,
  authDb,
  hostChanges,
  noteHostChange,
  pingDb,
  platformApi,
} from './platform-api.ts';
export { isReservedSubdomain, RESERVED_SUBDOMAINS } from './reserved-subdomains.ts';
export { normaliseHost, resolvableHost, resolveTenant } from './resolve-tenant.ts';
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
  setTenantWorkLimit,
  TENANT_WORK_DEFAULT,
  TENANT_WORK_WAIT_MS,
  TenantBusyError,
  type TenantWorkSettings,
  takeTenantWorkOver,
  tenantWorkInUse,
  tenantWorkSettingsOf,
} from './tenant-work.ts';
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
