// A second calculation of the holdings, made day by day, for test/holdings.test.ts. It keeps a plain log of
// what happened and replays it from the start for every question: an undone sale and an order called off are
// left out of the replay, with the buyer's holdings or our own. Days are painted into a calendar that the
// caller gives, and counted one by one. It shares no code with src and was written before it.
import type { HoldingKind, Subject } from '../src/types.ts';

export type RefHolder = {
  kind: HoldingKind;
  party: Subject | null;
  legalEntityId: string;
};
export type RefTo = RefHolder & { id: string; receivedOn: string | null };
export type RefHolding = RefTo & { from: string; to: string | null };

type Change = { t: 'change'; day: string; to: RefTo | null };
type CallOff = { t: 'callOff'; day: string; newId: string };
export type RefSale = {
  t: 'sale';
  id: string;
  holdingId: string;
  sold: boolean;
  internal: boolean;
};
export type RefLog = (Change | CallOff | RefSale)[];

type Painted = RefHolding & { openedBy: number; closedBy: number };

const ours = (h: RefHolder) => h.kind === 'own' || h.kind === 'consigned';
/**
 * Who had the unit before the order that `list` ends with: back from the end, over holdings of ours that
 * follow on each other and never had it here.
 */
function orderedFrom(list: RefHolding[]): { owner: RefHolding | null; passedOn: boolean } {
  let began = (list[list.length - 1] as RefHolding).from;
  let passedOn = false;
  for (const h of list.slice(0, -1).reverse()) {
    if (h.to !== began) break;
    if (!ours(h)) return { owner: h, passedOn };
    if (h.receivedOn !== null) break;
    began = h.from;
    passedOn = true;
  }
  return { owner: null, passedOn };
}

const sameParty = (a: Subject | null, b: Subject | null) =>
  a === null || b === null ? a === b : a.typeId === b.typeId && a.id === b.id;
const sameHolder = (a: RefHolder, b: RefHolder) =>
  a.kind === b.kind &&
  a.legalEntityId === b.legalEntityId &&
  (a.kind === 'own' || sameParty(a.party, b.party));

function replay(log: RefLog): Painted[] {
  const list: Painted[] = [];
  log.forEach((entry, at) => {
    if (entry.t === 'sale') return;
    const last = list[list.length - 1];
    const open = last !== undefined && last.to === null ? last : undefined;
    if (entry.t === 'change') {
      if (open && entry.to && sameHolder(open, entry.to)) return;
      if (open) Object.assign(open, { to: entry.day, closedBy: at });
      if (entry.to) {
        list.push({ ...entry.to, from: entry.day, to: null, openedBy: at, closedBy: -1 });
      }
      return;
    }
    // An order called off that stays in the replay: ours ends, and an owner before has a new holding.
    const before = orderedFrom(list).owner;
    Object.assign(open as Painted, { to: entry.day, closedBy: at });
    if (before) {
      list.push({
        id: entry.newId,
        kind: before.kind,
        party: before.party,
        legalEntityId: before.legalEntityId,
        receivedOn: null,
        from: entry.day,
        to: null,
        openedBy: at,
        closedBy: -1,
      });
    }
  });
  return list;
}

export function refHoldings(log: RefLog): RefHolding[] {
  return replay(log).map(({ openedBy: _o, closedBy: _c, ...h }) => h);
}

export function refSales(log: RefLog): RefSale[] {
  return log.filter((e): e is RefSale => e.t === 'sale');
}

/** Adds a change of hands, or says why not. */
export function refChange(
  log: RefLog,
  day: string,
  to: RefTo | null,
): RefLog | 'day_before_last' | 'holding_overlap' {
  const list = replay(log);
  const last = list[list.length - 1];
  if (last && day < last.from) return 'day_before_last';
  if (last && last.to !== null && day < last.to) return 'holding_overlap';
  return [...log, { t: 'change', day, to }];
}

export function refCallOff(
  log: RefLog,
  day: string,
  hasCosts: boolean,
  newId: string,
): RefLog | 'not_on_its_way' | 'day_before_last' {
  const list = replay(log);
  const open = list[list.length - 1];
  if (!open || open.to !== null || !ours(open) || open.receivedOn !== null) return 'not_on_its_way';
  if (day < open.from) return 'day_before_last';
  const { owner, passedOn } = orderedFrom(list);
  if (!hasCosts && !passedOn && owner) {
    // As if it had never been ordered: nothing from the end of the owner's holding on happened.
    const { closedBy } = owner as Painted;
    return log.filter((e, at) => e.t === 'sale' || at < closedBy);
  }
  return [...log, { t: 'callOff', day, newId }];
}

export function refUndoSale(log: RefLog, id: string): RefLog | 'sale_not_last' | 'internal_sale' {
  const sales = refSales(log);
  const sale = sales.find((s) => s.id === id);
  if (!sale) return 'sale_not_last';
  if (sale.internal) return 'internal_sale';
  const list = replay(log);
  const held = list.filter(ours);
  const mine = held[held.length - 1];
  if (!mine || !sale.sold || sale.holdingId !== mine.id) return 'sale_not_last';
  const soldOfMine = sales.filter((s) => s.sold && s.holdingId === mine.id);
  if (soldOfMine[soldOfMine.length - 1] !== sale) return 'sale_not_last';
  const after = list.slice(list.indexOf(mine) + 1);
  const buyer = after[0];
  // Two holders without a name are not known to be one.
  if (after.length > 1 && buyer?.party === null) return 'sale_not_last';
  if (buyer && after.some((h) => !sameParty(h.party, buyer.party))) return 'sale_not_last';
  // As if never sold: neither the sale nor anything that happened to the holder after ours began.
  return log.filter((e, at) => (e.t === 'sale' ? e !== sale : at <= mine.openedBy));
}

/** For every day of the calendar, the ids of the holdings that cover it, oldest first. */
export function refPaint(log: RefLog, calendar: readonly string[]): string[][] {
  const list = replay(log);
  return calendar.map((day) =>
    list.filter((h) => h.from <= day && (h.to === null || day <= h.to)).map((h) => h.id),
  );
}

export function refLastOwn(log: RefLog, legalEntityId?: string): string | null {
  let found: string | null = null;
  for (const h of replay(log)) {
    if (ours(h) && (legalEntityId === undefined || h.legalEntityId === legalEntityId)) found = h.id;
  }
  return found;
}

/** The holding a cost of the day belongs to, or `null` when it is refused. */
export function refHoldingFor(
  log: RefLog,
  calendar: readonly string[],
  day: string,
  holdingId?: string,
): string | null {
  const list = replay(log);
  const pool = list.some(ours) ? list.filter(ours) : list;
  if (holdingId !== undefined) return pool.some((h) => h.id === holdingId) ? holdingId : null;
  // The holding of the pool that began last, day by day up to the day asked.
  let found: string | null = pool[0]?.id ?? null;
  for (const today of calendar) {
    if (today > day) break;
    for (const h of pool) if (h.from === today) found = h.id;
  }
  return found;
}

/** The days after the later of the first day and the day it came, up to the end, one by one. */
export function refDaysHeld(
  log: RefLog,
  calendar: readonly string[],
  id: string,
  until?: string,
): number | null {
  const h = replay(log).find((x) => x.id === id);
  if (!h) return 0;
  const end = h.to ?? until;
  if (end === undefined) return null;
  if (h.receivedOn === null) return 0;
  let count = 0;
  for (const day of calendar) if (day > h.from && day > h.receivedOn && day <= end) count += 1;
  return count;
}

/** The first day of the calendar on which the unit was both bought and here, while it is our own. */
export function refInStockSince(
  calendar: readonly string[],
  holding: HoldingKind | 'none',
  acquiredOn: string | null,
  receivedOn: string | null,
): string | null {
  if (holding !== 'own' || receivedOn === null) return null;
  for (const day of calendar) {
    if (day >= receivedOn && (acquiredOn === null || day >= acquiredOn)) return day;
  }
  return null;
}
