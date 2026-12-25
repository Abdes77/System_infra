// How a rule or a function of the server says no. A refusal is thrown, before the first write, so that a
// caller may catch it inside its own transaction and go on; the server throws this same class. Answered,
// not thrown, are only: `moveUnitState`, `moveUnitToBranch`, `closeSalePeriod`, the `changed` of
// `setSalePrice` and the `lowerThanLast` of `addUnitReading`.

export const UNIT_REFUSAL_CODES = Object.freeze([
  'identifier_taken',
  'identifier_needed',
  'identifier_too_long',
  'already_ours',
  'other_holder',
  'is_here',
  'holding_overlap',
  'day_before_last',
  'holding_unknown',
  'not_on_its_way',
  'legal_entity_locked',
  'sale_not_last',
  'internal_sale',
  'sale_has_owner',
  'not_sold',
  'price_changed',
  'amount_invalid',
  'amount_too_large',
  'other_currency',
  'purchase_has_its_own_way',
  'purchase_has_owner',
  'purchase_exists',
  'already_reversed',
  'is_reversal',
  'mixed_holdings',
  'holding_needed',
  'period_locked',
  'no_measure',
  'reading_invalid',
  'day_invalid',
  'in_use',
  'not_found',
  'too_many',
  'not_available',
] as const);
export type UnitRefusalCode = (typeof UNIT_REFUSAL_CODES)[number];

/**
 * The message is the code: what people read comes from the catalog. `unitId` goes with `identifier_taken`
 * alone, and only when the caller may read the unit that has the identifier.
 */
export class UnitRefusal extends Error {
  readonly code: UnitRefusalCode;
  readonly unitId?: string;

  constructor(code: UnitRefusalCode, unitId?: string) {
    super(code);
    this.name = 'UnitRefusal';
    this.code = code;
    this.unitId = unitId;
  }
}
