// @erp/api-contract: the typed oRPC contract of the tenant API (docs/ARCHITECTURE.md section 10),
// its error codes and the feature keys. Browser-safe. Blocks never import it; they take the
// feature keys from `@erp/config`.
export {
  FEATURE_KEYS,
  FEATURES,
  type FeatureInfo,
  type FeatureKey,
  isFeatureKey,
} from '@erp/config';
export { ORG_UNIT_KINDS } from '@erp/permissions';
export { VIEWERS_LIMIT } from './contract/access.ts';
export { advertising, advertisingErrors } from './contract/advertising/core.ts';
export {
  AI_BUILDER_DESCRIPTION_MAX,
  AI_BUILDER_OPS_MAX,
  type AiBuilderProposal,
  aiBuilderProposalSchema,
} from './contract/ai-builder.ts';
export {
  API_KEY_NAME_MAX,
  API_KEY_USAGE_DAYS,
  API_KEYS_LIST_MAX,
  type ApiKeyItem,
} from './contract/api-keys.ts';
export {
  BILLING_CANCEL_REFUSALS,
  BILLING_CHANGE_REFUSALS,
  BILLING_CHECKOUT_REFUSALS,
  BILLING_TAKE_OFFER_REFUSALS,
  type BillingCancelRefusal,
  type BillingChangeRefusal,
  type BillingCheckoutRefusal,
  type BillingTakeOfferRefusal,
} from './contract/billing.ts';
export { FEED_CURSOR_MAX } from './contract/changes.ts';
export {
  COMMENT_BODY_MAX,
  COMMENTS_CURSOR_MAX,
  TIMELINE_LIMIT_DEFAULT,
  TIMELINE_LIMIT_MAX,
  type TimelineEntryOutput,
  timelineEntrySchema,
} from './contract/comments.ts';
export {
  IMPORT_INPUT_MAX_BYTES,
  IMPORT_MAPPING_MAX,
  IMPORT_PREVIEW_ROWS,
  IMPORT_RUNS_LISTED,
  type ImportDefinition,
  type ImportScheduleDefinition,
  type ImportScheduleItem,
  type ImportScheduleState,
  importDefinitionSchema,
  importPreviewSchema,
  importScheduleDefinitionSchema,
} from './contract/import-schedules.ts';
export { contract, type TenantContract } from './contract/index.ts';
export { INTAKE_PLAN_OBJECTS_MAX, type IntakePlanIssue } from './contract/intake/plan.ts';
export { type MeShell, shellSchema } from './contract/me.ts';
export {
  PORTAL_USER_NAME_MAX,
  PORTAL_USER_STATUSES,
  PORTAL_USERS_LIMIT_MAX,
  type PortalUserRow,
  portalUserRowSchema,
} from './contract/portal-users.ts';
export { shellModuleSchema } from './contract/shell.ts';
export type { SigninPolicyPart } from './contract/signin.ts';
export { SIGNUP_PAYMENTS, type SignupPayment } from './contract/signup.ts';
export * from './errors.ts';
export {
  type ContractJson,
  contractToJson,
  eachProcedure,
  type JsonValue,
  type ProcedureJson,
  procedureMetas,
  procedurePaths,
} from './json.ts';
export {
  EFFECTS,
  type ProcedureEffect,
  type ProcedureMeta,
  type ProcedureScope,
  procedure,
  SCOPES,
  type ViewMeta,
  viewProcedure,
} from './meta.ts';
export {
  PORTAL_NAME_MAX,
  type PortalContract,
  portalContract,
  portalMeSchema,
  portalProfileSetInputSchema,
  portalTotalsInputSchema,
} from './portal/contract.ts';
export {
  PORTAL_ACCESS,
  PORTAL_EFFECTS,
  type PortalAccess,
  type PortalEffect,
  type PortalProcedureMeta,
  portalProcedure,
} from './portal/meta.ts';
export {
  PUBLIC_API_VERSION,
  publicContract,
  publicPaths,
} from './public.ts';
export { QUOTA_KEYS, QUOTA_SITES, type QuotaKey } from './quota.ts';
export type { AssistantSend, AssistantTurn } from './schemas/assistant.ts';
export * as schemas from './schemas/index.ts';
export { type PersonalAnswer, personalSchema } from './schemas/personal.ts';
export {
  SCREEN_LIMITS,
  type ScreenDoc,
  type ScreenShapeCode,
  screenSchema,
} from './schemas/screen.ts';
export {
  type ModuleViewRow,
  VIEW_LIMIT_DEFAULT,
  VIEW_LIMIT_MAX,
  VIEW_PARAMS_MAX_BYTES,
  VIEW_SORT_MAX,
  type ViewCall,
  type ViewInput,
  type ViewOutput,
  type ViewParamsInput,
  type ViewQueryInput,
  type ViewSort,
  viewSchemas,
} from './schemas/views.ts';
export {
  SIGNIN_FIRST_FACTORS,
  SIGNIN_SECOND_FACTORS,
  type SigninFirstFactor,
  type SigninSecondFactor,
} from './signin-methods.ts';
