// @erp/blocks: the block contract, the registry, the data hooks and the block boundary
// (docs/ARCHITECTURE.md §9). Browser code; blocks get data only through the hooks.
export {
  BlockBoundary,
  type BlockBoundaryProps,
  BlockChunkError,
  BlockPlaceholder,
  blockShown,
  loadBlock,
  type PlaceholderReason,
  preloadBlock,
} from './Boundary.tsx';
// The text of a cell of outside data, for the builder's "Try it" (as the block draws it).
export { cellText } from './blocks/datasource.table/model.ts';
// How an ended import failed, for the pages that show one (the rules of the import dialog).
export { type ImportRowError, importReasons } from './blocks/list/import-model.ts';
export { andExpr, bindScope, joinFilters, knownSort } from './blocks/list/query.ts';
export * from './contract.ts';
export * from './fields/index.ts';
export { searchUnits } from './fields/unit-search.ts';
export { type UnitNode, unitOptions } from './fields/units.ts';
export { followIn, openTab } from './files-model.ts';
export * from './hooks.ts';
export { type KeyedType, keyedType, REQUIRED_FIELD_KEYS } from './inbox/keyed-type.ts';
export * from './inbox.ts';
export { knownViewQuery, type RowsQuery } from './known-rows.ts';
export { meetingRefusalKey } from './meetings/refusals.ts';
export * from './meetings.ts';
export * from './modules.ts';
export * from './panels.ts';
export { registerPortalBlocks } from './portal.ts';
export * from './registry.ts';
export * from './rows.ts';
export { ShowOnlyContext } from './show-only.ts';
export { registerStandardBlocks } from './standard.ts';
export { TABLE_HEAD_CLASS } from './tableHead.ts';
export * from './timeline-merge.ts';
