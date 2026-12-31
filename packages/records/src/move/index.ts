// The stages of a move of a record type to its own table, for the jobs that run them
// (docs/design/part-33.md 2.10).
export {
  checkSlice,
  countSlice,
  countsAreFresh,
  finishCheck,
  keepReady,
  startCheck,
} from './check.ts';
export { type CancelSlice, cancelMove, cleanMoved, retryMove } from './clean.ts';
export { columnsOf, type MoveColumn } from './columns.ts';
export {
  type MoveLimits,
  moveLimits,
  TYPE_MOVE_MAX_COLUMNS,
} from './constants.ts';
export { catchUpSlice, copySlice, MoveCopyError, startCopy } from './copy.ts';
export {
  answersOf,
  type ColumnState,
  type FlagDecision,
  flagDecision,
  hasWork,
  isNewRequest,
  type PlacementState,
  type WorkColumn,
  windowIsStale,
} from './decide.ts';
export {
  type MoveContext,
  MoveNotSplitError,
  type MoveOutcome,
  type MoveSlice,
} from './engine.ts';
export { fillSlice, requestFields, stripSlice } from './fields.ts';
export { type MoveProgress, progressOf } from './progress.ts';
export { MoveNotRevertibleError, type RevertOptions, revertType } from './revert.ts';
export {
  resetStaleWindow,
  runWindow,
  type WindowOptions,
  type WindowOutcome,
  type WindowReason,
  type WindowResult,
} from './window.ts';
