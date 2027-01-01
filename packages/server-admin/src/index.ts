// The staff API's package. Loading it registers the restore guard of the lifecycle operations
// (T11FS05: no restore of a tenant with a queued or running deletion or export), so the app, the
// staff job and `pnpm tenant:restore` all have it.
import { registerLifecycleRestoreGuard } from './lifecycle/operations.ts';

registerLifecycleRestoreGuard();

export { API_SERVER_OPTIONS } from '@erp/server/api-server';
export {
  type AdminDeps,
  createAdminApp,
  fleetCronBudgetMs,
  HEALTH_TTL_MS,
  lifecycleCronBudgetMs,
  rolloutCronBudgetMs,
  UNSAFE_TTL_MS,
} from './app.ts';
export {
  changesSomething,
  READ_ONLY_PROCEDURES,
  type StaffAuditEntry,
  type StaffAuditScope,
  type StaffAuditWriter,
  staffAudit,
} from './audit.ts';
export {
  adminAuthSecret,
  adminKeysProblem,
  adminSecretProblem,
  createStaffAuth,
  ensureStaffUser,
  getStaffSession,
  SEEDED_STAFF,
  STAFF_AUTH_BASE_PATH,
  STAFF_SESSION_SECONDS,
  type StaffAuth,
  type StaffUserInput,
  staffAuthRouter,
} from './auth/index.ts';
export {
  applyCredits,
  computeCredits,
  pendingCreditMonths,
  runMonthlyCredits,
} from './credits/index.ts';
export {
  CREDITS_PENDING_RULE,
  DATABASE_LAST_OPEN_RULE,
  FLEET_RULES,
  HEALTH_REASON_CODES,
  ISOLATION_DEFECT_RULE,
  JOBS_FAILING_OPEN,
  JOBS_FAILING_RULE,
  type RulesPartDeps,
  ruleSlot,
  rulesPart,
  SIGNUP_PLAN_RULE,
  TENANT_BAD_RULE,
  WORKER_DOWN_RULE,
} from './fleet/alert-rules.ts';
export {
  type Alert,
  type AlertCondition,
  AlertCursorError,
  type AlertDeps,
  type AlertPage,
  type AlertParam,
  type AlertParamKind,
  type AlertRule,
  type AlertRuleContext,
  type AlertSeverity,
  type AlertSubjectKind,
  acknowledgeAlert,
  alertEmails,
  alertLink,
  defineAlertRule,
  type EvaluateRulesOptions,
  type EvaluateRulesResult,
  evaluateRules,
  fitsParamKind,
  getAlert,
  type ListAlertsInput,
  listAlerts,
  raiseAlert,
  resolveAlert,
} from './fleet/alerts.ts';
export {
  claimPage,
  claimSlot,
  creditsPart,
  defaultFleetParts,
  FLEET_CRON_BUDGET_MS,
  FLEET_STOP_MARGIN_MS,
  FLEET_WORKER_BUDGET_MS,
  FLEET_WORKER_EVERY_MS,
  type FleetContext,
  type FleetPart,
  type FleetPartName,
  type FleetPartReport,
  type FleetTickOptions,
  type FleetTickSummary,
  HEALTH_EVERY_SECONDS,
  HEALTH_PAGE_SIZE,
  HEALTH_RULES,
  type HealthDeps,
  type HealthReason,
  type HealthState,
  healthOf,
  healthPart,
  readTenantHealth,
  refreshHealthPage,
  releaseLease,
  runFleetTick,
  startFleetTicks,
  sweepPart,
  type TenantHealth,
  type TickLoop,
  takeLease,
  withFleetTicks,
} from './fleet/index.ts';
export {
  ISOLATION_MIN_LEFT_MS,
  type IsolationCheck,
  type IsolationCheckDatabase,
  type IsolationCheckSeam,
  type IsolationPartDeps,
  IsolationRunningError,
  isolationPart,
  type RunIsolationCheckOptions,
  runIsolationCheck,
  setIsolationCheckForTests,
} from './fleet/isolation.ts';
export {
  type CreateRolloutInput,
  cancelRollout,
  createRollout,
  type GateReason,
  OPEN_ROLLOUT_STATES,
  type PlanRolloutPageOptions,
  type PlanRolloutPageResult,
  pauseRollout,
  planRolloutPage,
  ROLLOUT_CONCURRENCY,
  ROLLOUT_PLAN_PAGE,
  type Rollout,
  type RolloutControlOptions,
  type RolloutCursor,
  RolloutNotFoundError,
  type RolloutSelector,
  type RolloutState,
  resumeRollout,
  startRollout,
  type TargetState,
} from './fleet/rollouts/index.ts';
export {
  type LeasedRollout,
  leaseRollout,
  ROLLOUT_CRON_BUDGET_MS,
  ROLLOUT_LEASE_EXTRA_MS,
  ROLLOUT_MIN_LEFT_MS,
  ROLLOUT_WORKER_BUDGET_MS,
  ROLLOUT_WORKER_EVERY_MS,
  type RolloutTickContext,
  type RolloutTickDeps,
  type RolloutTickOptions,
  type RolloutTickReport,
  type RolloutTickSummary,
  releaseRollout,
  runRolloutTick,
} from './fleet/rollouts/tick.ts';
export { alertEmailText, alertText, reasonText } from './fleet/text.ts';
export {
  type AdminEnv,
  gateStage,
  type RolePermissionReader,
  requirePermission,
  type StaffSession,
  type StaffSessionReader,
  seededRolePermissions,
} from './gate.ts';
export { registerStaffJobs } from './jobs/index.ts';
export {
  EXPORT_BRANCH_PREFIX,
  type ExportSourceKind,
  exportBranches,
  exportSource,
  exportSourceFor,
} from './lifecycle/branch.ts';
export {
  cancelTenantSubscriptions,
  createDeleteRunner,
  DEFAULT_AUDIT_KEEP_YEARS,
  type DeletePhase,
  type DeleteRunnerOptions,
  deleteRunner,
  RETAIN_LAG_MS,
  TenantDeleteError,
} from './lifecycle/delete.ts';
export {
  archiveName,
  createExportExpiry,
  createExportRunner,
  DERIVED_TABLES,
  EXPORT_ENTRY_ROWS,
  EXPORT_FORMAT,
  EXPORT_KEEP_DAYS,
  EXPORT_PAGE_ROWS,
  type ExportPhase,
  type ExportRunnerOptions,
  type ExportSnapshot,
  type ExportSource,
  exportExpiry,
  exportKeyOf,
  exportRunner,
  liveSource,
} from './lifecycle/export.ts';
export { LIFECYCLE_HOURLY, LIFECYCLE_PER_TICK, LIFECYCLE_RUNNERS } from './lifecycle/index.ts';
export { jsonLines, jsonText } from './lifecycle/jsonl.ts';
export {
  CANCELLABLE_WHILE_RUNNING,
  type ClaimedOperation,
  cancelOperation,
  createOperation,
  getOperation,
  LIFECYCLE_OPERATION_OPEN,
  LIFECYCLE_RESTORE_GUARD,
  LifecycleError,
  type LifecycleErrorCode,
  type LifecyclePart,
  type LifecyclePartContext,
  type LifecyclePartReport,
  type LifecyclePartRun,
  type LifecycleRunner,
  lifecycleOperationGuard,
  type Operation,
  type OperationKind,
  type OperationState,
  registerLifecycleRestoreGuard,
  type SliceAnswer,
  type SliceContext,
} from './lifecycle/operations.ts';
export {
  RETAINED_ON_DELETION,
  type RetainedFile,
  type RetainedFileCursor,
  type RetainedTable,
  writeRetainedFile,
} from './lifecycle/retained.ts';
export {
  LIFECYCLE_LEASE_MS,
  LIFECYCLE_MAX_ATTEMPTS,
  LIFECYCLE_STOP_MARGIN_MS,
  LIFECYCLE_WORKER_BUDGET_MS,
  LIFECYCLE_WORKER_EVERY_MS,
  type LifecycleSeams,
  type LifecycleTickOptions,
  type LifecycleTickSummary,
  runLifecycleTick,
  runLifecycleWorkerTick,
  runOperationInline,
  type SliceOutcome,
} from './lifecycle/tick.ts';
export { STAFF_ONLY_MARKER } from './marker';
export {
  type DatabaseLook,
  evidenceFresh,
  type LookOptions,
  lookAtDatabases,
  REACH_RULES,
  startDatabaseLooks,
} from './ops/index.ts';
export {
  type PlaybookTickOptions,
  type PlaybookTickResult,
  runPlaybookTick,
  startPlaybookRunner,
} from './playbooks/runner.ts';
export type { AdminContext } from './procedures/base.ts';
export { type DeletedTenant, deleteTenant, hasOpenRestoreRun } from './procedures/delete.ts';
export { procedures } from './procedures/index.ts';
export {
  clearStaffRoleCache,
  STAFF_ROLE_CACHE_MS,
  tableRolePermissions,
} from './staff-roles.ts';
export {
  isStaffRoleKey,
  STAFF_ROLE_KEY,
  type StaffChangeRefusal,
  staffCovers,
} from './staff-rules.ts';
export {
  passByCall,
  runStaffTasks,
  type StaffTasksSummary,
  startPassesBy,
  startStaffTaskLoop,
} from './staff-tasks/index.ts';
export {
  STAFF_ACCESS_TOPIC,
  STAFF_TENANT_ACCESS,
  type StaffTenantAccess,
  type StaffTenantAccessEntry,
  type StaffTenantAccessSeam,
  type StaffTenantRole,
  setStaffTenantAccessForTests,
  staffProcessRole,
  staffTenantDb,
} from './tenant-access.ts';
