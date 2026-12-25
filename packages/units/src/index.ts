// @erp/units stands alone: relative imports only, each naming its file with the `.ts` extension, no
// `node:` module (browser-safe) and only erasable TypeScript, so that plain `node` loads it. Every name is
// listed here, never a star export; `test/surface.test.ts` holds the list, which is final since TIP9S01.
export type { UnitMoved, UnitsApi, UnitsHandles } from './api.ts';
export type { CheckDigitName, CheckDigitResult } from './check-digit.ts';
export { CHECK_DIGITS, checkDigit } from './check-digit.ts';
export type { UnitCostTotals } from './costs.ts';
export { expectedCosts, reverseOf, stands, totalsOf } from './costs.ts';
export { daysBetween, isDay } from './days.ts';
export type { Arrival, Holder, HoldingChange, HoldingOutcome, UnitPlace } from './holdings.ts';
export {
  applyHolding,
  arrivalOf,
  callOffOrder,
  comingIn,
  daysHeld,
  holderAt,
  holderOf,
  holdingFor,
  holdingsOn,
  inStock,
  inStockSince,
  lastOwnHolding,
  onItsWay,
  orderRefusal,
  stateAfterArrival,
  stateAfterHolder,
  undoSale,
} from './holdings.ts';
export { IDENTIFIER_LIMIT, normaliseIdentifier } from './identifiers.ts';
export type { NetAnswer, SaleNet, SaleNetReader, SaleScheme } from './margin.ts';
export { marginOf, netOf, SALE_NET_ORDER } from './margin.ts';
export type { Reading, ReadingJudged } from './readings.ts';
export {
  compareReadings,
  judgeReading,
  MEASURE_UNITS,
  measureUnitFits,
  normaliseReading,
  UNIT_MEASURES,
} from './readings.ts';
export type { UnitRefusalCode } from './refusal.ts';
export { UNIT_REFUSAL_CODES, UnitRefusal } from './refusal.ts';
export type { SideField, SideTable, VisibleFields } from './side-fields.ts';
export { SIDE_FIELDS, sidesFor, withoutHidden } from './side-fields.ts';
export type {
  MoveAnswer,
  MoveAsked,
  MoveRefusal,
  MoveTargets,
  PackMoves,
  SaleNow,
} from './states.ts';
export { backState, canMove, forSaleOf, saleOnMove, UNIT_MOVES } from './states.ts';
export type {
  BringIn,
  FieldValue,
  HoldingKind,
  HoldingValue,
  LocalizedText,
  Money,
  Subject,
  UnitClass,
  UnitCostEntry,
  UnitCostKind,
  UnitHolder,
  UnitHolderAsked,
  UnitHolding,
  UnitHow,
  UnitIssue,
  UnitMargin,
  UnitMeasure,
  UnitProfile,
  UnitSalePeriod,
  UnitState,
} from './types.ts';
export { HOLDING_KINDS, UNIT_COST_KINDS, UNIT_STATES } from './types.ts';
