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

export { currentDbRole, setDbRole } from './db-role.ts';
export {
  type IsolationDefect,
  type IsolationDefectCode,
  type IsolationProbeOptions,
  type IsolationReport,
  probeIsolation,
} from './isolation-probe.ts';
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
