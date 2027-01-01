// @erp/config: configuration formats, layers, `resolveConfig` and `planUpgrade`
// (docs/contracts/configuration.md). Pure and safe for the browser. The formats, layers and rules
// (S029) are in `./format`; the draft operations and the rebase (S031) are in `./ops`; the change
// list of a template upgrade (S033) is in `./diff`; the document of a non-publisher's preview
// (T04S03) is in `./preview`; what of a body needs `builder.role_apps` (T04S10) is in `./role-apps`;
// the patches of overrides and their merge (T04S14) are in `./merge`. The kind `workflow` (part 8,
// T08CS01) is checked by `workflowObjectBodySchema`, the body schema of `@erp/workflow`; its formulas
// and tree (T08CS04) by `./workflow-check`, the one file that loads the formula parser. What of a
// body needs `access.rules` (T12CS06) and `access.tags` (TUI02S05) is in `./access-rules`. The kind `view` (part 9, T09BS01) is
// checked by `viewObjectBodySchema`; `viewFieldRefs` lists the fields a view names. The delegation
// rule on publish and rollback (T12DS06) is `roleDelegationIssues` in `./delegation-check`. The kind
// `data_source` (part 9, T09FS01) is checked by `dataSourceObjectBodySchema`; what its input and
// pointers are read with is in `./data-source`, who is given one is `dataSourceKept`. Who may hold a
// role, a member or somebody of the customer portal (T20BS01), is in `./portal`.

// The form of an operation's name in a `runOperation` action (part 60).
export { PART_NAME_PATTERN } from '@erp/module-registry/names';
// The role variables and the check of a role condition, for the browser code that may not import
// `@erp/permissions` itself (the condition editor of the builder, TUI02), and the expansion of tag
// rules, which the role editor's words are compared with.
// The staff app shows this limit and does not depend on `@erp/permissions`.
export {
  expandTagRules,
  parseRoleCondition,
  ROLE_VARIABLES,
  ROLES_PER_USER_DEFAULT,
  ROLES_PER_USER_KEY,
  type RoleVariable,
} from '@erp/permissions';
export {
  type AccessRuleUnits,
  type AccessTagUnits,
  accessRuleUnits,
  accessTagUnits,
} from './access-rules.ts';
export * from './contract.ts';
export { isJsonPointer, PARAM_PLACEHOLDER, paramNames } from './data-source.ts';
export {
  addedTypeIds,
  arrivingRoleIds,
  type RoleDelegationInput,
  type RoleDelegationIssue,
  roleDelegationIssues,
} from './delegation-check.ts';
export { planUpgrade } from './diff.ts';
export { FAIR_USE, type FairUse, fairUseOf } from './fair-use.ts';
export * from './feature-keys.ts';
export { FEATURES, type FeatureInfo } from './features.ts';
export {
  changeIssues,
  conditionFields,
  dataSourceObjectBodySchema,
  effectiveConfig,
  isPatchEntry,
  migrateConfigDoc,
  parseConfigDoc,
  referencedIds,
  rolesOf,
  stackIssues,
  toSchemaView,
  type ViewFieldRef,
  viewFieldRefs,
  viewObjectBodySchema,
  workflowObjectBodySchema,
} from './format/index.ts';
export { nodesOf } from './format/refs.ts';
export { INTAKE_LIMITS, type IntakeLimits, intakeLimitsOf } from './intake-limits.ts';
export {
  CONFIG_LIMIT_KEYS,
  type ConfigLimits,
  configLimitsOf,
  DEFAULT_CONFIG_LIMITS,
  isLimitValue,
  limitOr,
} from './limits.ts';
export { lockedModules, type ModuleLock } from './locked-modules.ts';
export {
  type AnswerBlock,
  type AnswerInline,
  type Inline,
  isSafeHref,
  type MarkdownBlock,
  type MarkdownOptions,
  parseInline,
  parseMarkdown,
} from './markdown.ts';
export {
  applyPatch,
  diffBody,
  isObjectPatch,
  type MergeChoices,
  materialize,
  rebasePatch,
} from './merge.ts';
export { NAV_ICON_NAMES, type NavIconName } from './nav-icons.ts';
export { hasNewSteps, withNewSteps } from './new-step-ops.ts';
export { applyOps, rebaseDraft, same as sameJson } from './ops.ts';
export { applyPersonalNav, applyPersonalPage } from './personal/apply.ts';
export { appIds } from './personal/ids.ts';
export {
  PERSONAL_ORDER_IDS,
  type PersonalBase,
  type PersonalLayout,
  type PersonalOp,
  type PersonalOrder,
} from './personal/layout.ts';
export { PERSONAL_LIMITS } from './personal/limits.ts';
export { PERSONAL_LISTS, type PersonalList } from './personal/lists.ts';
export { applyPersonalOps, placesBehindLater, reconcileLayout } from './personal/ops.ts';
export type { PersonalOwn } from './personal/own.ts';
export { mustStay } from './personal/stay.ts';
export {
  isMemberRole,
  isPortalRole,
  PORTAL_BLOCK_FEATURES,
  PORTAL_LINK_MAX_DAYS_DEFAULT,
  PORTAL_LINK_MAX_DAYS_KEY,
  PORTAL_ROLES_PER_USER_DEFAULT,
  PORTAL_ROLES_PER_USER_KEY,
  portalLinkMaxDays,
  portalRolesPerUserLimit,
  type RoleAudience,
} from './portal.ts';
// What a portal role is not shown of a stored calculation, for the words of the role editor.
export { portalPolicy, type StoredRead, storedReads } from './portal-policy.ts';
export { PREVIEW_DRAFT_KINDS, previewDoc } from './preview.ts';
export {
  dataSourceKept,
  type ProposedInput,
  previewsDraftSources,
  resolveConfig,
  resolveProposed,
  resolveRecordTypes,
} from './resolve.ts';
export { type RoleAppUnits, roleAppUnits } from './role-apps.ts';
export {
  expandedRoleDef,
  liveRoleDef,
  type RoleSchemas,
  type RoleSource,
  roleDefChanged,
} from './role-compare.ts';
export { SITE_LIMIT_DEFAULTS, type SiteLimits, siteLimitsOf } from './site-limits.ts';
export { TRIAL_DEFAULTS, withTrialGuards } from './trial-defaults.ts';
export { VOICE_USER_DAY_SECONDS, voiceDaySecondsOf } from './voice-limits.ts';
export {
  checkerFor,
  PERSON_FIELD,
  resetWorkflowCheckCache,
  WORKFLOW_CHECK_CACHE_MAX,
  WORKFLOW_PURPOSE_RULES,
  type WorkflowEnvOptions,
  type WorkflowFormulaRead,
  workflowCheckCounters,
  workflowFormulaEnv,
  workflowFormulaIssues,
  workflowFormulaReads,
  workflowPersonReads,
} from './workflow-check.ts';
export {
  DEFAULT_WORKFLOW_LIMITS,
  WORKFLOW_LIMIT_KEYS,
  type WorkflowLimits,
} from './workflow-limits.ts';
