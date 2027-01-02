// @erp/db. This file holds the contract of docs/contracts/tenancy.md: implementations live in
// their own files and are re-exported from here.

// The owner run of the dated parts (`maintainDatedParts`) is not exported: app processes hold no
// migrator URL; owner code imports `./dated-parts.ts` by path (T11AS02a). Nor is the drop of an
// archived month (T11FS02), for the same reason: only the shape of the look it is handed is.
export type {
  ArchivedMonth,
  ArchiveFault,
  LookAtArchive,
  PlatformQuery,
} from './archive-drop.ts';
// T12IS01 (design part-12-t12i, section 2): the hashes of the audit log's chain, pure.
export {
  type AuditChainKind,
  type AuditChainLink,
  type AuditRowText,
  chainHash,
  detailHash,
  FIRST_PREV,
  metaHash,
  newSalt,
} from './audit-chain.ts';
// The size of a tenant database (TS6CS07, part 30 2.12): one fixed read as erp_admin.
export { type DatabaseSizeOptions, databaseSizeBytes } from './capacity.ts';
export {
  bumpFeedEpoch,
  configuredDatabaseIds,
  expireFeed,
  FEED_EPOCH_SQL,
  FEED_HORIZON_SQL,
  FEED_ROW_LIMIT,
  type FeedRead,
  type FeedRow,
  readChanges,
  readFeedHeads,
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
export {
  type ConfigStateReport,
  configStateMoment,
  configStateOf,
  reportConfigStates,
} from './config-state.ts';
export { isDbUnavailable, isWriteHeldUp, markUndone } from './connection-failure.ts';
export * from './contract.ts';
export {
  type DatabasePartsStatus,
  type DatedPartAction,
  type DatedPartStatus,
  type DatedPartsOptions,
  datedPartsByDatabase,
  datedPartsDatabaseIds,
  datedPartsStatus,
} from './dated-parts.ts';
export { type DbLimits, setDbLimits } from './db-limits.ts';
export { currentDbRole, setDbRole } from './db-role.ts';
export { foreignDbUrls, opsConfigured, positiveIntegerOr } from './env.ts';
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
// TS6CS06: the platform's `waitUntil` for work that goes on after the answer.
export { keepAlive } from './keep-alive.ts';
// The switch of the audit log (`switchLogs` of `./logs-switch.ts`, T11AS07) is not exported either:
// it runs as the migrator from the online step `1150_logs_switch` and `pnpm db:logs` only.
// T11AS03 (part 11, 4.1): the one seam that knows the four log tables; the test seams of the
// flag (`forceLogFlag`, `setLogFlagClock`) are reached through `@erp/db/testing` only.
export {
  AUDIT_LOG_SOURCE,
  AUDIT_PART_ROWS_MAX,
  AUDIT_ROWS_TEXT_MAX,
  AUDIT_TABLES,
  AUDIT_VIEW,
  type AuditCursor,
  type AuditLogRow,
  type AuditPage,
  type AuditPageFilter,
  type AuditPartRowsOptions,
  type AuditReader,
  type AuditRowsAfterOptions,
  type AuditTable,
  auditDateOf,
  auditLineText,
  auditListQuery,
  auditPartRows,
  auditRowStaffNames,
  auditRowsAfter,
  auditRowsByIds,
  auditStaffNames,
  type DatedPartsReport,
  type DatedPartsTableReport,
  type DatedPartsWarning,
  datedPartsReport,
  decodeAuditCursor,
  hiddenFromTenant,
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
  readAuditPage,
  resetLogFlagCache,
  SWEEP_JOBS_DONE_DAYS,
  SWEEP_OUTBOX_DAYS,
  settleOutboxRows,
  sweepOldLogs,
  updateOutboxRow,
  uuid7Floor,
} from './logs.ts';
export { type OfferValues, offerInForce } from './offer-in-force.ts';
export { processOutbox } from './outbox.ts';
export { AUTOMATIC_DELETION_REASON, pausedDeletionSql } from './paused-deletion.ts';
export {
  PERSON_ELSEWHERE,
  PERSON_TABLES,
  type PersonElsewhereRule,
  type PersonEntry,
  type PersonPlaceKey,
  type PersonRule,
  type PersonSide,
  personPlaceKeys,
  restoredPlaceKeys,
} from './person-tables.ts';
export {
  countLeavingAnew,
  markNameLater,
  markPersonal,
  type OwnParams,
  ownColumns,
  ownRows,
  type PersonalPart,
  type PersonalTable,
  type PersonalUser,
  personalUser,
} from './personal.ts';
export {
  type AuthDb,
  authDb,
  hostChanges,
  noteHostChange,
  pingDb,
  platformApi,
  platformApiIn,
  staffChangeWaitMs,
} from './platform-api.ts';
export {
  closeTenantToChanges,
  closeTenantUnless,
  purgeOrder,
  purgeTenantBatch,
  purgeTenantData,
  TenantNotBeingDeletedError,
  TenantNotClosedError,
  tenantIsOpen,
  tenantRowsLeft,
} from './purge.ts';
// T12HS03: as which role a tenant database is opened for background work of the staff side.
export {
  type ReachWhy,
  staffDatabaseIds,
  type TenantReach,
  TenantReachOffError,
  tenantReach,
  withTickReach,
} from './reach.ts';
// TS7BS12: the one exception to the region guard; only provisioning enters it.
export { withCrossRegion } from './region-scope.ts';
export {
  type LocalDatabaseIdsOptions,
  localDatabaseIds,
  type SweepLocalTenantsOptions,
  servesDatabase,
  sweepLocalTenants,
} from './region-sweep.ts';
export {
  appRegion,
  appRegionProblem,
  CONTROL_PLANE_REGION,
  isRegionalDeployment,
  REGIONS,
  regionCursor,
  servedDatabaseRegions,
  servingRegion,
} from './regions.ts';
// The registry lookups (TS6AS04a, part 30 4.1); `databaseUrl` and the cache seams stay internal
// (tools import them from src/registry.ts by path), so `getTenantDb` stays the way to tenant data.
export {
  type ListDatabasesOptions,
  listDatabases,
  type TenantDatabaseIdsOptions,
  tenantDatabaseIds,
} from './registry.ts';
export { type ReportingState, reportingState } from './reporting.ts';
export { isReservedSubdomain, RESERVED_SUBDOMAINS } from './reserved-subdomains.ts';
export { normaliseHost, resolvableHost, resolveTenant } from './resolve-tenant.ts';
export { RESTORE_SWAP_SQL, restoreStageClear, restoreStagePut } from './restore.ts';
export {
  assertSafeDbRole,
  type PlainRoleProblem,
  plainRoleProblem,
  type RoleHearer,
  tellUnsafeOps,
} from './role-safety.ts';
export {
  credentialAad,
  decodeBase64Strict,
  loadSecretKeys,
  openSecret,
  parseKeyRing,
  type RingKey,
  sealSecret,
} from './seal.ts';
export type { BeaconRow, BeaconSource } from './site-beacons.ts';
export {
  closeSnapshot,
  registerSnapshotHostSuffix,
  SnapshotError,
  type SnapshotErrorCode,
  type SnapshotOverride,
  snapshotPlatformDb,
  snapshotTenantDb,
} from './snapshot.ts';
export { type StoredMap, storedMap } from './stored-map.ts';
export {
  currentTenantStorage,
  getTenantDb,
  setTransactionLimitMs,
} from './tenant-db.ts';
export {
  type RestoreKind,
  TENANT_TABLES,
  type TenantTableInfo,
  TRANSIENT_TABLES,
  tenantTableIssues,
  UNEXPORTED_PERSONAL_TABLES,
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
// The touch of a dedicated database (TS6CS06, part 30 2.15), what a worker needs of it; the note
// after a write and the test seams stay internal.
export { type TouchDatabaseOptions, touchDatabase, withoutTouch } from './touch.ts';
export { holdsCredentials, URL_CREDENTIALS } from './url-scrub.ts';
export {
  type AuditEntry,
  commitChange,
  type EventDoneOptions,
  failEvent,
  insertBeacon,
  markEventDone,
  recordEventDone,
  registerPreCommitCheck,
  settleEvents,
  writeAuditEntry,
  writeEvent,
  writePointer,
} from './write-path.ts';
