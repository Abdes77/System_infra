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
} from './store/index-plan.ts';
export { blockedBy, removeLinks, syncLinks } from './store/links.ts';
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
