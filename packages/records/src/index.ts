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
export {
  formatPattern,
  type NumberPattern,
  PATTERN_DIGITS_DEFAULT,
  PATTERN_MAX,
  type PatternEntity,
  type PatternPart,
  parsePattern,
  patternNeedsEntity,
  patternPeriod,
} from './model/pattern.ts';
export {
  erasePersonalOnRecord,
  erasePersonalOnRecordIn,
  invalidPersonalCursor,
  PERSONAL_PAGE_BYTES,
  PERSONAL_PAGE_FRAME,
  PERSONAL_PAGE_ROWS,
  type PersonalOnRecordValue,
  personalJsonBytes,
  personalOnRecord,
  personalRowsThatFit,
} from './personal/person.ts';
export {
  changeOwnFields,
  createPersonalValues,
  NothingWritten,
  OWN_FIELD_COLUMNS,
  type OwnFieldRow,
  ownFieldOf,
  type PersonalValueLimits,
  type PersonalValues,
  type PersonalValuesDeps,
  personalValuesSql,
  writeOwnRow,
} from './personal/values.ts';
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
  UNCHECKABLE_DETAIL,
} from './store/attachments.ts';
export {
  type AuditDetailInput,
  auditDetailsFor,
  EVERY_TYPE,
  RECORD_AUDIT_KIND,
} from './store/audit-detail.ts';
export {
  applyDefaults,
  type ComputeContext,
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
  RECALC_JOB_PAGE_MAX,
  RECALC_PAGE_MAX,
  RECOMPUTE_CAUSES,
  RECOMPUTE_PAGE_MAX,
  type Readiness,
  type RecalcInput,
  type RecalcResult,
  type RecomputeCause,
  type RecomputeInput,
  type RecomputeNext,
  type RecomputeResult,
  readinessOf,
  recalcComputed,
  recomputeChanged,
  recomputeReaches,
  reconcileComputed,
  withReadiness,
  writeComputed,
} from './store/computed.ts';
export { countLiveByType, fieldsWithValues, type LiveCount } from './store/counts.ts';
export {
  LOCK_RESTARTS_MAX,
  type LockedRow,
  type LockedRows,
  lockParents,
  lockWithParents,
} from './store/document-locks.ts';
export {
  allNumbersPrinted,
  anyPostedDocuments,
  countPostedDocuments,
  type DaySpan,
  type DocumentScope,
  type DocumentStatus,
  documentStatus,
  hasPostedDocument,
  PRINTED_SLICE_MAX,
} from './store/document-state.ts';
export { filterIssue } from './store/filter-check.ts';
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
  type CommandWrite,
  carryDeletes,
  commandIdOf,
  type DeleteRow,
  hasAuditAfter,
  lastDeletes,
  typesWrittenByOthers,
  versionActorOf,
  versionOfCommand,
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
  hasPattern,
  NUMBER_FILL_JOB,
  NUMBER_PAGE_MAX,
  nextPatternNumber,
  numberedAtPosting,
  type PatternRow,
  periodDays,
  withoutNumberedRequired,
} from './store/numbering.ts';
export { checkOrgUnitValues, fillDefaultOrgUnit } from './store/org-units.ts';
export { type SetOwnerInput, setRecordOwner } from './store/owner.ts';
export { checkWrite, type DryWrite, holdReadable, mayAllLinked, mayWrite } from './store/rights.ts';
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
  databaseRefusal,
  dropSystem,
  refuseSystemRows,
  withoutSystemFields,
} from './store/system-fields.ts';
export {
  createTotalsMemory,
  TOTALS_MEMORY_MAX,
  TOTALS_MEMORY_MIN_MS,
  TOTALS_MEMORY_TTL_MS,
  type TotalsMemoryOptions,
} from './store/totals-memory.ts';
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
export { recordTables, untouchedSince, WRITTEN_BY_MAX, writtenBy } from './store/written.ts';
