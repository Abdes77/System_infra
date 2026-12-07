// @erp/records: the record store (docs/contracts/records.md §6). Server only.
export { ForbiddenError, ValidationError } from '@erp/db';
export * from './contract.ts';
export { createRecordStore } from './store/index.ts';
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
