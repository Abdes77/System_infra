// @erp/ads-signals stands alone: relative imports only, each naming its file with the `.ts`
// extension. Plain `node` loads this file by type stripping, so use only erasable TypeScript: no
// `enum`, no `namespace`, no constructor parameter properties; `import type` / `export type` for
// types. The public names are those of spec Q41.202, each named here, never as a star export.
export { anomaly } from './anomaly.ts';
export { compareRates } from './compare.ts';
export { DEFAULTS } from './defaults.ts';
export { fatigue } from './fatigue.ts';
export { pacing } from './pacing.ts';
export { rates, smoothedRate, totals } from './rates.ts';
export { splitBudget } from './split.ts';
export type {
  DayPoint,
  Metric,
  Pacing,
  PacingInput,
  Rates,
  Series,
  SplitItem,
  Totals,
  Trial,
  Verdict,
  WasteInput,
} from './types.ts';
export { waste } from './waste.ts';
