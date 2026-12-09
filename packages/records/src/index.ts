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
  matchesQuery,
  QUERY_WORDS_MAX,
  queryWords,
  SEARCH_FIELD_TYPES,
  searchText,
  searchWords,
  syncSearchIndex,
  tsQueryText,
} from './store/search.ts';
