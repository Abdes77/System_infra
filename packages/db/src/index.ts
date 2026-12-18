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
  type IsolationDefect,
  type IsolationDefectCode,
  type IsolationProbeOptions,
  type IsolationReport,
  probeIsolation,
} from './isolation-probe.ts';
export { processOutbox } from './outbox.ts';
export { type AuthDb, authDb, pingDb, platformApi } from './platform-api.ts';
// The registry lookups (TS6AS04a, part 30 4.1); `databaseUrl` and the cache seams stay internal
// (tools import them from src/registry.ts by path), so `getTenantDb` stays the way to tenant data.
export {
  type ListDatabasesOptions,
  listDatabases,
  type TenantDatabaseIdsOptions,
  tenantDatabaseIds,
} from './registry.ts';
export { isReservedSubdomain, RESERVED_SUBDOMAINS } from './reserved-subdomains.ts';
export { normaliseHost, resolveTenant } from './resolve-tenant.ts';
export { RESTORE_SWAP_SQL, restoreStageClear, restoreStagePut } from './restore.ts';
export { assertSafeDbRole } from './role-safety.ts';
export {
  credentialAad,
  decodeBase64Strict,
  loadSecretKeys,
  openSecret,
  parseKeyRing,
  type RingKey,
  sealSecret,
} from './seal.ts';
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
export { URL_CREDENTIALS } from './url-scrub.ts';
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
