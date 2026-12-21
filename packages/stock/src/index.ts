// @erp/stock stands alone: relative imports only, each naming its file with the `.ts` extension,
// and no `node:` module (browser-safe). Plain `node` loads this file by type stripping, so use
// only erasable TypeScript: no `enum`, no `namespace`, no constructor parameter properties;
// `import type` / `export type` for types. Add each new name here by name, never as a star export.
export {
  formatRate,
  parseRate,
  RATE_SCALE,
  rateFromUnit,
  rateOf,
  roundDiv,
  valueAtRate,
  valueOf,
} from './cost.ts';
export type {
  MoveKind,
  PlanEntry,
  PlanInput,
  PlanIssue,
  PlanLine,
  PlanResult,
} from './plan.ts';
export { planMove, planReversal } from './plan.ts';
export {
  formatQty,
  parseQty,
  QTY_LIMIT,
  QTY_SCALE,
  qtyToNumber,
  StockMathError,
} from './quantity.ts';
export type { StockState } from './state.ts';
export { stockKey } from './state.ts';
