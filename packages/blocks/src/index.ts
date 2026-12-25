// @erp/blocks: the block contract, the registry, the data hooks and the block boundary
// (docs/ARCHITECTURE.md §9). Browser code; blocks get data only through the hooks.
export {
  BlockBoundary,
  type BlockBoundaryProps,
  BlockChunkError,
  BlockPlaceholder,
  loadBlock,
  type PlaceholderReason,
  preloadBlock,
} from './Boundary.tsx';
export { andExpr, bindScope, joinFilters, knownSort } from './blocks/list/query.ts';
export * from './contract.ts';
export * from './fields/index.ts';
export { searchUnits, type UnitNode, unitOptions } from './fields/units.ts';
export * from './hooks.ts';
export { type KeyedType, keyedType, REQUIRED_FIELD_KEYS } from './inbox/keyed-type.ts';
export * from './inbox.ts';
export { meetingRefusalKey } from './meetings/refusals.ts';
export * from './meetings.ts';
export * from './registry.ts';
export { ShowOnlyContext } from './show-only.ts';
export { registerStandardBlocks } from './standard.ts';
export * from './timeline-merge.ts';
