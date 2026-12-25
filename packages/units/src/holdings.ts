// Whose a unit is, and since when (design part 48, D19 and 10.2). Lists are oldest first, as `unitHoldings`
// gives them; nothing is changed in place. The signatures are final (TIP9S01); TIP9S04 writes the rules.
import { pending } from './pending.ts';
import type {
  HoldingKind,
  HoldingValue,
  Subject,
  UnitHolder,
  UnitHolding,
  UnitSalePeriod,
  UnitState,
} from './types.ts';

export type Holder = { kind: HoldingKind; party: Subject | null; legalEntityId: string };

/** `to: null` only closes the open holding. */
export type HoldingChange = {
  onDate: string;
  to: (Holder & { id: string; unitId: string; receivedOn: string | null }) | null;
};

/** `opened` is the id of the holding that is open now and was not before, `closed` of the one that was. */
export type HoldingOutcome =
  | { ok: true; periods: UnitHolding[]; opened: string | null; closed: string | null }
  | { ok: false; reason: 'holding_overlap' | 'day_before_last' };

export function applyHolding(
  periods: readonly UnitHolding[],
  change: HoldingChange,
): HoldingOutcome {
  return pending('TIP9S04', periods, change);
}

/** The holding of a day; the later one on a day two of them share. */
export function holderAt(periods: readonly UnitHolding[], day: string): UnitHolding | null {
  return pending('TIP9S04', periods, day);
}

/** Every holding of a day, both of a shared one. */
export function holdingsOn(periods: readonly UnitHolding[], day: string): UnitHolding[] {
  return pending('TIP9S04', periods, day);
}

/** The last own or consigned holding: the totals of a unit are its. */
export function lastOwnHolding(
  periods: readonly UnitHolding[],
  of?: { legalEntityId?: string },
): UnitHolding | null {
  return pending('TIP9S04', periods, of);
}

/** The holding a cost of `day` belongs to (D21). `UnitRefusal`: `holding_unknown`. */
export function holdingFor(
  periods: readonly UnitHolding[],
  day: string,
  holdingId?: string,
): UnitHolding {
  return pending('TIP9S04', periods, day, holdingId);
}

export function holderOf(holding: UnitHolding | null): UnitHolder {
  return pending('TIP9S04', holding);
}

/** Takes the values of the unit, never of a holding, whose own `receivedOn` stays after delivery. */
export function inStock(unit: { holding: HoldingValue; receivedOn: string | null }): boolean {
  return pending('TIP9S04', unit);
}

/** Takes the values of the unit, never of a holding, whose own `receivedOn` stays after delivery. */
export function inStockSince(unit: {
  holding: HoldingValue;
  acquiredOn: string | null;
  receivedOn: string | null;
}): string | null {
  return pending('TIP9S04', unit);
}

/** Takes the values of the unit, never of a holding, whose own `receivedOn` stays after delivery. */
export function onItsWay(unit: {
  holding: HoldingValue;
  receivedOn: string | null;
  state: UnitState;
}): boolean {
  return pending('TIP9S04', unit);
}

/** The days a unit was here under a holding; `null` while it is open and `until` is not given. */
export function daysHeld(holding: UnitHolding, until?: string): number | null {
  return pending('TIP9S04', holding, until);
}

export type UnitPlace = {
  state: UnitState;
  holding: HoldingValue;
  party: Subject | null;
  legalEntityId: string | null;
  receivedOn: string | null;
};

export type Arrival = 'intake' | 'arrival' | 'return' | 'already_ours' | 'other_holder' | 'is_here';

/** What it is when a unit comes in, or why it cannot. `undoes` is the holder of the sold holding. */
export function arrivalOf(unit: UnitPlace | null, asked: Holder & { undoes?: Holder }): Arrival {
  return pending('TIP9S04', unit, asked);
}

/** Why a unit cannot be ordered; `null` when it can. */
export function orderRefusal(unit: UnitPlace | null): null | 'already_ours' | 'is_here' {
  return pending('TIP9S04', unit);
}

export function stateAfterArrival(
  state: UnitState | null,
  how: 'intake' | 'arrival' | 'return',
  kind: HoldingKind,
): UnitState {
  return pending('TIP9S04', state, how, kind);
}

/** For a move to `received`: whether the unit comes in by it, and its day. */
export function comingIn(
  from: UnitState,
  receivedOn: string | null,
  onDate: string,
): { how: 'arrival' | 'return' | null; receivedOn: string | null } {
  return pending('TIP9S04', from, receivedOn, onDate);
}

/** The state of a unit whose holder changes; `to: null` when nobody is named. */
export function stateAfterHolder(
  state: UnitState,
  to: HoldingKind | null,
  here: boolean,
): UnitState {
  return pending('TIP9S04', state, to, here);
}

/** The holdings after an order is called off; `newId` is for a holding that has to begin again. */
export function callOffOrder(
  periods: readonly UnitHolding[],
  i: { onDate: string; hasCosts: boolean; newId: string },
): HoldingOutcome | { ok: false; reason: 'not_on_its_way' } {
  return pending('TIP9S04', periods, i);
}

/** The holdings and sale periods after a sale is undone (D19). */
export function undoSale(
  holdings: readonly UnitHolding[],
  sales: readonly UnitSalePeriod[],
  periodId: string,
):
  | { ok: true; holdings: UnitHolding[]; sales: UnitSalePeriod[]; holdingId: string }
  | { ok: false; reason: 'sale_not_last' | 'internal_sale' } {
  return pending('TIP9S04', holdings, sales, periodId);
}
