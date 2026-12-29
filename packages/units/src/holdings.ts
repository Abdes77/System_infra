// Whose a unit is, and since when (design part 48, D19 and 10.2). Lists are oldest first, as `unitHoldings`
// gives them; nothing is changed in place. An undone holding stays in the list and counts for nothing, in
// every function here. "Ours" is `own` or `consigned`.
import { daysBetween } from './days.ts';
import { UnitRefusal } from './refusal.ts';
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

const isOurs = (kind: HoldingValue | null): boolean => kind === 'own' || kind === 'consigned';

const counting = (periods: readonly UnitHolding[]): UnitHolding[] =>
  periods.filter((p) => !p.undone);

function sameParty(a: Subject | null | undefined, b: Subject | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.typeId === b.typeId && a.id === b.id;
}

/** The same kind, party and legal entity; our own has no party. */
function sameHolder(
  a: { kind: HoldingValue; party?: Subject | null; legalEntityId: string | null },
  b: Holder,
): boolean {
  return (
    a.kind === b.kind &&
    a.legalEntityId === b.legalEntityId &&
    (b.kind === 'own' || sameParty(a.party, b.party))
  );
}

/**
 * Closes the open holding on `onDate` and opens the new one. The day is judged first, also when the holder
 * stays the same and so nothing changes.
 */
export function applyHolding(
  periods: readonly UnitHolding[],
  change: HoldingChange,
): HoldingOutcome {
  const { onDate, to } = change;
  const last = counting(periods).at(-1);
  if (last && onDate < last.from) return { ok: false, reason: 'day_before_last' };
  if (last && last.to !== null && onDate < last.to) return { ok: false, reason: 'holding_overlap' };
  const open = last && last.to === null ? last : null;
  if (open && to && sameHolder(open, to)) {
    return { ok: true, periods: [...periods], opened: null, closed: null };
  }
  const next = periods.map((p) => (p === open ? { ...p, to: onDate } : p));
  if (to) {
    next.push({
      id: to.id,
      unitId: to.unitId,
      kind: to.kind,
      party: to.kind === 'own' ? null : to.party,
      legalEntityId: to.legalEntityId,
      from: onDate,
      to: null,
      receivedOn: to.receivedOn,
      undone: false,
    });
  }
  return { ok: true, periods: next, opened: to?.id ?? null, closed: open?.id ?? null };
}

/** The holding of a day; the later one on a day two of them share. */
export function holderAt(periods: readonly UnitHolding[], day: string): UnitHolding | null {
  const found = periods.findLast((p) => !p.undone && p.from <= day);
  return found && (found.to === null || day <= found.to) ? found : null;
}

/** Every holding of a day, both of a shared one. */
export function holdingsOn(periods: readonly UnitHolding[], day: string): UnitHolding[] {
  return counting(periods).filter((p) => p.from <= day && (p.to === null || day <= p.to));
}

/** The last own or consigned holding: the totals of a unit are its. */
export function lastOwnHolding(
  periods: readonly UnitHolding[],
  of?: { legalEntityId?: string },
): UnitHolding | null {
  const entity = of?.legalEntityId;
  return (
    periods.findLast(
      (p) => !p.undone && isOurs(p.kind) && (entity === undefined || p.legalEntityId === entity),
    ) ?? null
  );
}

/** The holding a cost of `day` belongs to (D21). `UnitRefusal`: `holding_unknown`. */
export function holdingFor(
  periods: readonly UnitHolding[],
  day: string,
  holdingId?: string,
): UnitHolding {
  const all = counting(periods);
  const ours = all.filter((p) => isOurs(p.kind));
  // Only a unit that was never ours takes a holding of somebody else.
  const pool = ours.length > 0 ? ours : all;
  const found =
    holdingId === undefined
      ? (pool.findLast((p) => p.from <= day) ?? pool[0])
      : pool.find((p) => p.id === holdingId);
  if (!found) throw new UnitRefusal('holding_unknown');
  return found;
}

/** Whose a holding says the unit is; a consigned one is its owner's (design part 48, section 18). */
export function holderOf(holding: UnitHolding | null): UnitHolder {
  if (!holding || holding.undone) return { kind: 'unknown' };
  if (holding.kind === 'own') return { kind: 'own' };
  return holding.party
    ? { kind: 'other', ownerTypeId: holding.party.typeId, ownerId: holding.party.id }
    : { kind: 'unknown' };
}

/**
 * Our own and here. Takes the values of the unit, never of a holding, whose own `receivedOn` stays after
 * delivery.
 */
export function inStock(unit: { holding: HoldingValue; receivedOn: string | null }): boolean {
  return unit.holding === 'own' && unit.receivedOn !== null;
}

/**
 * The later of the day it was acquired and the day it came, while in stock. Takes the values of the unit,
 * never of a holding, whose own `receivedOn` stays after delivery.
 */
export function inStockSince(unit: {
  holding: HoldingValue;
  acquiredOn: string | null;
  receivedOn: string | null;
}): string | null {
  const { acquiredOn, receivedOn } = unit;
  if (!inStock(unit) || receivedOn === null) return null;
  return acquiredOn !== null && acquiredOn > receivedOn ? acquiredOn : receivedOn;
}

/**
 * Our own, not here yet and not handed over. Takes the values of the unit, never of a holding, whose own
 * `receivedOn` stays after delivery.
 */
export function onItsWay(unit: {
  holding: HoldingValue;
  receivedOn: string | null;
  state: UnitState;
}): boolean {
  return unit.holding === 'own' && unit.receivedOn === null && unit.state !== 'delivered';
}

/**
 * The days a unit was here under a holding, from the later of its first day and its own `receivedOn`; `null`
 * while it is open and `until` is not given. 0 for one that never came and for an undone one.
 */
export function daysHeld(holding: UnitHolding, until?: string): number | null {
  if (holding.undone) return 0;
  const end = holding.to ?? until;
  if (end === undefined) return null;
  const { from, receivedOn } = holding;
  if (receivedOn === null) return 0;
  // From the later of the two days is the shorter of the two distances.
  return Math.max(0, Math.min(daysBetween(from, end), daysBetween(receivedOn, end)));
}

export type UnitPlace = {
  state: UnitState;
  holding: HoldingValue;
  party: Subject | null;
  legalEntityId: string | null;
  receivedOn: string | null;
};

export type Arrival = 'intake' | 'arrival' | 'return' | 'already_ours' | 'other_holder' | 'is_here';

const hasLeft = (unit: UnitPlace): boolean =>
  unit.state === 'delivered' || unit.state === 'archived' || unit.holding === 'none';

/** What it is when a unit comes in, or why it cannot. `undoes` is the holder of the sold holding. */
export function arrivalOf(unit: UnitPlace | null, asked: Holder & { undoes?: Holder }): Arrival {
  if (!unit) return 'intake';
  const here = unit.receivedOn !== null;
  if (asked.undoes) {
    if (isOurs(unit.holding) && here && unit.state === 'sold') return 'already_ours';
    return sameHolder(asked.undoes, asked) ? 'return' : 'other_holder';
  }
  if (hasLeft(unit)) return 'return';
  const same = sameHolder({ ...unit, kind: unit.holding }, asked);
  if (!here) return same ? 'arrival' : 'other_holder';
  if (unit.holding === 'own') return 'already_ours';
  return same ? 'is_here' : 'intake';
}

/** Why a unit cannot be ordered; `null` when it can. */
export function orderRefusal(unit: UnitPlace | null): null | 'already_ours' | 'is_here' {
  if (!unit || hasLeft(unit)) return null;
  if (isOurs(unit.holding)) return 'already_ours';
  return unit.receivedOn === null ? null : 'is_here';
}

export function stateAfterArrival(
  state: UnitState | null,
  how: 'intake' | 'arrival' | 'return',
  kind: HoldingKind,
): UnitState {
  if (state === null || how === 'return') return 'received';
  if (how === 'arrival') return state === 'expected' ? 'received' : state;
  if (state === 'in_preparation' || state === 'ready') return state;
  if ((state === 'for_sale' || state === 'reserved') && isOurs(kind)) return state;
  return 'received';
}

/** For a move to `received`: whether the unit comes in by it, and its day. */
export function comingIn(
  from: UnitState,
  receivedOn: string | null,
  onDate: string,
): { how: 'arrival' | 'return' | null; receivedOn: string | null } {
  if (from === 'expected') return { how: 'arrival', receivedOn: receivedOn ?? onDate };
  if (from === 'delivered' || from === 'archived') {
    return { how: 'return', receivedOn: receivedOn ?? onDate };
  }
  return { how: null, receivedOn };
}

/** The state of a unit whose holder changes; `to: null` when nobody is named. */
export function stateAfterHolder(
  state: UnitState,
  to: HoldingKind | null,
  here: boolean,
): UnitState {
  const back = here ? 'received' : 'expected';
  if (state === 'delivered') return state;
  if (state === 'sold') return isOurs(to) ? back : state;
  if (to === null) return 'archived';
  if (!isOurs(to) && (state === 'for_sale' || state === 'reserved')) return back;
  return state;
}

/**
 * The holdings after an order is called off; `newId` is for a holding that has to begin again. A unit of
 * ours that was passed on before it came goes back to who had it before the first of our holdings.
 */
export function callOffOrder(
  periods: readonly UnitHolding[],
  i: { onDate: string; hasCosts: boolean; newId: string },
): HoldingOutcome | { ok: false; reason: 'not_on_its_way' } {
  const all = counting(periods);
  const ours = all.at(-1);
  if (!ours || ours.to !== null || !isOurs(ours.kind) || ours.receivedOn !== null) {
    return { ok: false, reason: 'not_on_its_way' };
  }
  if (i.onDate < ours.from) return { ok: false, reason: 'day_before_last' };
  // Back over our holdings that follow on each other and never had the unit here.
  let first = ours;
  let at = all.length - 2;
  for (; at >= 0; at -= 1) {
    const h = all[at] as UnitHolding;
    if (!isOurs(h.kind) || h.receivedOn !== null || h.to !== first.from) break;
    first = h;
  }
  const before = all[at];
  const owner = before && !isOurs(before.kind) && before.to === first.from ? before : null;
  // A holding of ours in between cannot be undone with it, so it ends as one with costs does.
  if (owner && !i.hasCosts && first === ours) {
    const next = periods.map((p) => {
      if (p === ours) return { ...p, undone: true };
      return p === owner ? { ...p, to: null } : p;
    });
    return { ok: true, periods: next, opened: owner.id, closed: ours.id };
  }
  const next = periods.map((p) => (p === ours ? { ...p, to: i.onDate } : p));
  if (owner) next.push({ ...owner, id: i.newId, from: i.onDate, to: null, receivedOn: null });
  return { ok: true, periods: next, opened: owner ? i.newId : null, closed: ours.id };
}

/** The holdings and sale periods after a sale is undone (D19). */
export function undoSale(
  holdings: readonly UnitHolding[],
  sales: readonly UnitSalePeriod[],
  periodId: string,
):
  | { ok: true; holdings: UnitHolding[]; sales: UnitSalePeriod[]; holdingId: string }
  | { ok: false; reason: 'sale_not_last' | 'internal_sale' } {
  const notLast = { ok: false, reason: 'sale_not_last' } as const;
  const period = sales.find((s) => s.id === periodId);
  if (!period) return notLast;
  // Before anything else: after such a sale the last own holding is the sister entity's.
  if (period.internal) return { ok: false, reason: 'internal_sale' };
  const ours = lastOwnHolding(holdings);
  if (!ours) return notLast;
  const lastSale = sales.findLast(
    (s) => s.holdingId === ours.id && s.endReason === 'sold' && !s.undone,
  );
  if (lastSale !== period) return notLast;
  const after = new Set(counting(holdings.slice(holdings.indexOf(ours) + 1)));
  const [buyer] = after;
  // Several holders are one buyer only by a party that is named.
  if (
    buyer &&
    after.size > 1 &&
    (!buyer.party || [...after].some((p) => !sameParty(p.party, buyer.party)))
  ) {
    return notLast;
  }
  return {
    ok: true,
    holdings: holdings.map((p) => {
      if (p === ours) return { ...p, to: null };
      return after.has(p) ? { ...p, undone: true } : p;
    }),
    sales: sales.map((s) => (s === period ? { ...s, undone: true } : s)),
    holdingId: ours.id,
  };
}
