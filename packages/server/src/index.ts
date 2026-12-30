import type { stripeClient } from './billing/index.ts';

/** The one table of digits, for the staff server, which does not import `@erp/money` itself. */
export { currencyDigits } from '@erp/money';
export {
  adjustFunds,
  checkInvoiced,
  compareSpend,
  type FeeSource,
  FUNDS_INVOICE_KIND,
  FundsError,
  FundsNotSettledError,
  type FundsNotSettledReason,
  feeOf,
  feeOfTenant,
  fundsOverview,
  fundsRows,
  fundsUnsettled,
  hasFunds,
  ledgerSpendOf,
  resolveFee,
  setFeeOverride,
  settleFundsForDeletion,
  staffRefund,
  startFundsPort,
} from './advertising/funds/index.ts';
export { type FundsPort, fundsPort, registerFundsPort } from './advertising/funds-port.ts';
export { accountName } from './advertising/managed/account-name.ts';
export { type PlatformLink, platformLink } from './advertising/managed/links.ts';
export {
  DETAIL_MEMBERS,
  type DetailMember,
  REQUIRED_MEMBERS,
} from './advertising/managed/members.ts';
export { REQUEST_REASONS, type RequestReason } from './advertising/managed/reasons.ts';
export { REQUEST_STATES, type RequestState } from './advertising/managed/request.ts';
export {
  MANAGED_PLATFORMS,
  type ManagedPlatform,
  PLATFORM_RULES,
} from './advertising/managed/rules.ts';
export {
  type ManagedSettings,
  type SettingKey,
  settingOf,
  settingSchemas,
} from './advertising/managed/settings.ts';
export {
  type AdsTaskCode,
  putAdsTask,
  TASKS,
  taskRule,
  taskText,
} from './advertising/managed/tasks.ts';
export { managedText } from './advertising/managed/text.ts';
export { tradeOf, trades } from './advertising/managed/trades.ts';
export {
  allowedKindsOf,
  BUILDER_MAX_STEPS,
  BuilderRunError,
  type DraftProposal,
  PROPOSAL_OPS_MAX,
  type ProposalIssue,
  type ProposeDraftOpsInput,
  proposeDraftOps,
} from './ai/builder-help.ts';
export { countDailyKey } from './ai-limit.ts';
export { type AppDeps, createApp } from './app.ts';
export { AUTOMATION_DEFINITIONS, baseSha256, contentSha256 } from './automations/index.ts';
export { AUTOMATIONS_RESULTS_JOB } from './automations/results-job.ts';
export {
  DEFAULT_GRACE_DAYS,
  DEFAULT_SHUT_DAYS,
  daysLeft,
  lockAtOf,
  type StageInput,
  stageOf,
} from './billing/grace.ts';
export {
  type CancelOutcome,
  cancelSubscription,
  createStripeClient,
  customerOfTenant,
  EVENT_STRIPE_MS,
  idOf as stripeIdOf,
  PLAN_KEY,
  putChargeRefunds,
  putDisputeRevenue,
  putInvoiceRevenue,
  REVENUE_BATCH,
  REVENUE_EVENTS,
  type RevenueDeps,
  type RevenueResult,
  revenueOfEvent,
  stripeClient,
  subscriptionOfInvoice,
  usesStripeMock,
} from './billing/index.ts';
export { brandingOf, type TenantBranding } from './branding.ts';
export {
  DESIGN_PACKS_FEATURE,
  type DesignModeChoice,
  designChoiceOf,
  designOf,
  platformDesignPack,
  tenantDesign,
  tenantDesignPack,
} from './design.ts';
export {
  adminHost,
  appDomain,
  DEPLOY_MODE_INVALID,
  deployMode,
  deployModeProblem,
  deployModeTest,
  domainSettingsProblem,
  domainSettingsResponse,
  isPlatformHost,
  isPlatformSubdomain,
  PLATFORM_DOMAINS,
  platformAppHost,
  platformHosts,
  resolveWorkspace,
  staffSettingsRefusal,
  TENANT_DOMAIN_INVALID,
  tenantDomain,
} from './domain.ts';
export { JOB_MESSAGE_WITHHELD, registerServerJobs, withholdJobMessage } from './jobs/index.ts';
export { TOTALS_SYNC_JOB } from './jobs/totals-sync.ts';
export { keepStricterAfterRestore, knowledgeInForce } from './knowledge/restore.ts';
export { busySeconds } from './middleware/busy.ts';
export type {
  AppEnv,
  HostInfo,
  RequestContext,
  TenantContext,
  TenantInfo,
  UserInfo,
} from './middleware/context.ts';
export { tenantContext, tenantOf } from './middleware/context.ts';
export {
  retryAfterOf,
  SERVICE_RETRY_AFTER_SECONDS,
  serviceUnavailable,
  serviceUnavailableError,
  tenantBusyError,
  tenantBusyResponse,
} from './middleware/errors.ts';
export {
  hostingRefusal,
  hostingRefusalError,
  hostingRefusalResponse,
  logDatabaseMismatch,
  TENANT_MOVING_RETRY_SECONDS,
  withRetryAfter,
} from './middleware/hosting.ts';
export { type ErrorReporter, reportError } from './middleware/report.ts';
export { STAFF_FEATURE } from './middleware/workspace.ts';
export {
  MONEY_ENTITIES_LIMIT_DEFAULT,
  MONEY_ENTITIES_LIMIT_KEY,
  type RateAnswer,
  type RateQuery,
  type RateSource,
  rateSourceFor,
  usableCurrencies,
} from './money/index.ts';
export {
  type AppliedPack,
  appliedPacks,
  definePackApplier,
  type EntityPackAnswer,
  entityPack,
  type PackApplier,
  type PackApplierAnswer,
  type PackApplierContext,
  type PackArea,
  packAppliers,
  packRegistry,
  requirePack,
} from './packs/index.ts';
export { forgetPersonal, forgetPersonalIn } from './personal/forget.ts';
export { procedures } from './procedures/index.ts';
export {
  ProvisionError,
  type Provisioned,
  type ProvisionOptions,
  type ProvisionRefusal,
  provision,
} from './provision.ts';
export { regionsOffered } from './regions/offered.ts';
export { reusedFieldIssues } from './reused-fields.ts';
export {
  CRON_BUDGET_MS,
  type CronDrain,
  type CronDrainSummary,
  DRAIN_BUDGET_MS,
  givenSecret,
  secretMatches,
} from './routes/cron.ts';
export type { RouteModule } from './routes/index.ts';
export { routes } from './routes/index.ts';
export {
  createModuleSettingsReader,
  type ModuleSettingsReader,
  moduleSettingsFor,
  moduleSettingsRegistry,
  registerModuleSettings,
  SettingConflictError,
  SettingNotEditableError,
  SettingNotFoundError,
} from './settings-module/index.ts';
export { publishedConfigOf } from './usage-sweep.ts';
export { VOICE_RECORDING_KIND } from './voice/recordings.ts';
export { ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS } from './voice/settings.ts';
export {
  DEFAULT_WORKFLOW_LIMITS,
  WORKFLOW_LIMIT_KEYS,
  type WorkflowLimits,
  workflowLimitsOf,
} from './workflows/limits.ts';
export {
  conditionIssues,
  entryIds,
  hiddenFor,
  hiddenNameIssues,
  hiddenNames,
  type PublishHolder,
  readsEveryRecord,
  roleDefOf,
  roleDiffers,
  type TriggerReadIssue,
  type TriggerWriteIssue,
  triggerReadIssues,
  triggerWriteIssues,
  WORKFLOWS_ACTIVE_KEY,
  type WorkflowName,
  type WorkflowRead,
  type WorkflowWrite,
  workflowNames,
  workflowReads,
  workflowsActiveOf,
  workflowWrites,
} from './workflows/publish-check.ts';

/** The Stripe client of the product (`@erp/server-admin` uses this type: it has no `stripe` dependency). */
export type StripeClient = ReturnType<typeof stripeClient>;
export {
  BOOLEAN_PAIRS,
  type BooleanPair,
  bodyBytes,
  DATE_FORMATS,
  DATE_TIME_FORMATS,
  type DateFormat,
  type DateTimeFormat,
  type HeaderIssue,
  headerIssue,
  headerSchema,
  type LearnedBody,
  type LearnedField,
  type LearnedIssue,
  type LearnedTable,
  type LearnedTransform,
  learnedBodySchema,
  readLearnedBody,
  unfamiliarHeaders,
} from './intake/learned/format.ts';
