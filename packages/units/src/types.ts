// The types of a unit: one physical thing a tenant buys, sells, repairs or stores (design part 48,
// section 10.2). Days are `YYYY-MM-DD`, times are ISO in UTC. `Money`, `FieldValue`, `LocalizedText` and
// `UnitIssue` have the shapes the record store and the catalogs use; they are copied, because this package
// imports nothing, and TypeScript takes the same shape as the same type.
//
// A member of an answer whose field is hidden from the caller is absent; it is `null` when the caller may
// see it and there is none. Who adds up takes an absent member as unknown, never as zero.

/** Whole minor units and an ISO 4217 code: `{ amount: 1050, currency: 'EUR' }` is 10.50 EUR. */
export type Money = { amount: number; currency: string };
/** A record of any type, by the id of its type and its own id. */
export type Subject = { typeId: string; id: string };
/** A text by language. */
export type LocalizedText = Record<string, string>;
/** A stored value of a field. */
export type FieldValue = string | number | boolean | Money | string[];
/** Why a value was refused, in the shape of the record store's validation issue. */
export type UnitIssue = { path: string; code: string; message?: string; ruleId?: string };

/** The nine states (D20). The words people read come from the industry's pack. */
export const UNIT_STATES = Object.freeze([
  'expected',
  'received',
  'in_preparation',
  'ready',
  'for_sale',
  'reserved',
  'sold',
  'delivered',
  'archived',
] as const);
export type UnitState = (typeof UNIT_STATES)[number];

/** Whose a unit is (D19). An ordered unit is `own` or `consigned` from the day it is ordered. */
export const HOLDING_KINDS = Object.freeze(['own', 'consigned', 'customer', 'stored'] as const);
/** The kind of one holding. */
export type HoldingKind = (typeof HOLDING_KINDS)[number];
/** The value of the unit's field `holding`: `none` when it has left us and nobody is named. */
export type HoldingValue = HoldingKind | 'none';

export const UNIT_COST_KINDS = Object.freeze([
  'purchase',
  'work',
  'part',
  'outside',
  'goods',
  'transport',
  'fee',
  'cover',
  'storage',
  'commission',
  'other',
] as const);
export type UnitCostKind = (typeof UNIT_COST_KINDS)[number];

/** What the use of a unit is counted in; its class says which. */
export type UnitMeasure = 'distance' | 'hours' | 'count';

/** Whose a unit is at a time. A consigned one is `other`, with its owner (design section 18). */
export type UnitHolder =
  | { kind: 'own' }
  | { kind: 'other'; ownerTypeId: string; ownerId: string }
  | { kind: 'unknown' };

/** The holder a caller names when a unit comes in or changes hands. */
export type UnitHolderAsked = 'own' | { kind: 'consigned' | 'customer' | 'stored'; party: Subject };

/** What a caller knows of a unit; `fields` is keyed by field id. */
export type UnitProfile = {
  classKey: string;
  title?: string;
  maker?: string;
  model?: string;
  variant?: string;
  colour?: string;
  modelYear?: number;
  firstUseOn?: string;
  usage?: { value: string; at: string };
  fields?: Record<string, FieldValue>;
};

/** A class of units. `pack` is `null` for one the tenant made itself. */
export type UnitClass = {
  key: string;
  pack: string | null;
  name: LocalizedText;
  namePlural: LocalizedText;
  measure: UnitMeasure | null;
  measureUnit: string | null;
  storable: boolean;
  retired: boolean;
  main: string | null;
  identifiers: string[];
  fields: string[];
  required: string[];
  publicFields: string[];
};

/** A time in which a unit was held by one holder. An undone one stays in the list and counts for nothing. */
export type UnitHolding = {
  id: string;
  unitId: string;
  kind: HoldingKind;
  /** Absent: hidden from the caller. */
  party?: Subject | null;
  legalEntityId: string;
  from: string;
  to: string | null;
  receivedOn: string | null;
  undone: boolean;
};

/** One entry of cost. `base` is in the currency of the holding's legal entity, `null` without a rate yet. */
export type UnitCostEntry = {
  id: string;
  unitId: string;
  holdingId: string;
  kind: UnitCostKind;
  expected: boolean;
  amount: Money;
  base: Money | null;
  date: string;
  legalEntityId: string;
  source: Subject & { line?: string };
  /** The entry this one takes back. */
  reverses: string | null;
  /** Another entry took this one back. */
  reversed: boolean;
  note: string | null;
  at: string;
};

/** A time in which a unit was on sale. Prices are with tax; an absent one is hidden from the caller. */
export type UnitSalePeriod = {
  id: string;
  unitId: string;
  holdingId: string;
  from: string;
  to: string | null;
  endReason: 'sold' | 'withdrawn' | 'other' | null;
  internal: boolean;
  undone: boolean;
  soldOn: string | null;
  firstPrice?: Money | null;
  lastPrice?: Money | null;
  salePrice?: Money | null;
};

/** The margin of one holding (D22), all in the currency of its legal entity. */
export type UnitMargin = {
  holdingId: string;
  periodId: string | null;
  state: 'complete' | 'tax_open' | 'incomplete';
  scheme: string | null;
  net: Money | null;
  costs: Money;
  margin: Money | null;
  expected: { costs: Money; margin: Money | null } | null;
};

/** How a unit came into the house (D27). */
export type UnitHow = 'intake' | 'arrival' | 'return' | 'import';

/** One unit of existing stock that is brought in from another system (D26); `row` is its row in the file. */
export type BringIn = {
  row: number;
  profile: UnitProfile;
  identifiers: { kind: string; value: string; main?: boolean }[];
  branchId: string | null;
  legalEntityId: string;
  holder: UnitHolderAsked;
  state: 'expected' | 'received' | 'in_preparation' | 'ready' | 'for_sale';
  /** The day it was acquired or ordered. */
  acquiredOn: string;
  /** Needed for every state but `expected`; on or after `acquiredOn`. */
  receivedOn?: string;
  forSaleOn?: string;
  purchaseCost?: Money;
};
