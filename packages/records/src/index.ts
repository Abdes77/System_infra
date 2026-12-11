// @erp/records: the record store (docs/contracts/records.md §6). Server only.
export { ForbiddenError, ValidationError } from '@erp/db';
export * from './contract.ts';
export {
  ensureRecordIndexFields,
  FILL_DELAY_MS,
  FILL_PAGE,
  type FillBudget,
  type FillOptions,
  type FillResult,
  fillRecordIndex,
  type IndexFieldRef,
} from './index-fill.ts';
export { afterRemove, afterSave, type WriteChanges } from './store/after-write.ts';
export {
  type AttachmentAccess,
  attachedFiles,
  claimFiles,
  type DownloadCheck,
  type DownloadRefusal,
  detachFiles,
  fileForDownload,
  type HeldFile,
} from './store/attachments.ts';
export {
  type ComputedChange,
  computeJobValues,
  FieldNotReadyError,
  FORMULA_RECALC_PROGRESS,
  FORMULA_RECALCULATED,
  FORMULA_RECOMPUTED,
  FORMULA_VALUES_CHANGED,
  type FormulaReconcilePlan,
  failComputed,
  fieldReady,
  type JobValuesResult,
  type NotReadyPath,
  overlayFilling,
  RECALC_ERROR_DEFAULT,
  RECALC_PAGE_MAX,
  type Readiness,
  type RecalcInput,
  type RecalcResult,
  readinessOf,
  recalcComputed,
  reconcileComputed,
  withReadiness,
  writeComputed,
} from './store/computed.ts';
export { countLiveByType, type LiveCount } from './store/counts.ts';
export {
  COUNT_CAP,
  GUARD_REFUSE_FROM,
  GUARD_SLOW_FROM,
  GUARD_TIME_LIMIT_MS,
  type GuardLimits,
  guardLimits,
  resetGuardLimits,
  setGuardLimits,
} from './store/guard.ts';
export {
  type AuditBackfillPage,
  backfillVersionsFromAudit,
  hasAuditAfter,
} from './store/history.ts';
export { createRecordStore } from './store/index.ts';
export {
  type IndexPlanChoice,
  type IndexPlanCounts,
  type IndexPlanQuery,
  indexPlanCounts,
  type ListPlan,
  planList,
  recordIndexOff,
  resetIndexPlanCounts,
  suggestIndex,
} from './store/index-plan.ts';
export {
  applyDeleteRules,
  blockedBy,
  DELETE_RULES_LIMIT_MAX,
  type DeleteRulesInput,
  type DeleteRulesResult,
  isLinkTarget,
  removeLinks,
  type SystemWriteContext,
  syncLinks,
} from './store/links.ts';
export {
  assignNumbers,
  dropNumbered,
  type FillNumbersInput,
  type FillNumbersResult,
  fillNumbers,
  formatNumber,
  NUMBER_FILL_JOB,
  NUMBER_PAGE_MAX,
  withoutNumberedRequired,
} from './store/numbering.ts';
export {
  matchesQuery,
  QUERY_WORDS_MAX,
  queryWords,
  SEARCH_FIELD_TYPES,
  searchText,
  searchWords,
  syncSearchIndex,
  tsQueryText,
} from './store/search.ts';
export {
  buildUniqueKeys,
  type FieldSettingsContext,
  type FieldSettingsJob,
  freeUniqueKeys,
  reconcileFieldSettings,
  syncUniqueKeys,
  UNIQUE_BUILD_JOB,
  UNIQUE_DELETE_PAGE,
  UNIQUE_PAGE_MAX,
  UNIQUE_SAMPLE_MAX,
  type UniqueBuildInput,
  type UniqueBuildResult,
  type UniqueState,
  uniqueCanonical,
  uniqueHash,
  wantsKeys,
} from './store/unique.ts';
