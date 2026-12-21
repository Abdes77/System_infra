// @erp/purchasing: the pure arithmetic of purchasing (design part 17, section 4.1).
// The package is pure and browser-safe: no clock, no randomness, no I/O, no `node:` module, no
// package, no workspace import. Only relative imports with the `.ts` extension.
// Only erasable TypeScript is used, because the plan's checks load this file with plain `node`
// (type stripping): no `enum`, no `namespace`, no constructor parameter properties; use
// `import type` / `export type` for types.
// Every name is exported by name from this file, never through a wildcard re-export. The surface is
// exactly design 4.1 as re-cut: 23 values and 10 types (`test/surface.test.ts`); the helper result
// types stay inside their modules (their shapes are the functions' return types).

export {
  allocate,
  applyStatedTax,
  calculatePurchase,
  type PurchaseCalcLine,
  type PurchaseCalculation,
  type PurchaseRow,
} from './calculate.ts';
export { grniClearing } from './grni.ts';
export {
  checkReceipt,
  checkReceiptReversal,
  closeLine,
  invoiceStateOf,
  type LineQty,
  openQuantity,
  receiptStateOf,
  toInvoice,
} from './lines.ts';
export {
  type MatchInput,
  type MatchPolicy,
  matchLine,
  matchStateOf,
} from './match.ts';
export {
  applyPercent,
  PurchaseMathError,
  parsePercent,
  QTY_ONE,
  roundDiv,
} from './math.ts';
export {
  checkPayment,
  paymentStateOf,
} from './payables.ts';
export { suggestQuantity } from './suggest.ts';
export {
  type DeterminePurchaseInput,
  type DeterminePurchaseResult,
  determinePurchaseTax,
  PURCHASE_KINDS,
  type PurchaseCode,
  type PurchaseKind,
} from './tax.ts';
