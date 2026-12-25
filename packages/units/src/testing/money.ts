// The writing functions of the stand-in that concern money: costs, sale periods and their prices.
import type { UnitsApi } from '../api.ts';
import { exactAmount, reverseOf, stands } from '../costs.ts';
import { holdingFor, lastOwnHolding } from '../holdings.ts';
import { UnitRefusal } from '../refusal.ts';
import type { Money, UnitCostEntry } from '../types.ts';
import { endPeriod, newPeriod, requirePrice, writeSale } from './sales.ts';
import {
  isOurs,
  lastSaleOf,
  openHolding,
  openPeriod,
  type Period,
  type Store,
  saleNow,
  type Unit,
} from './store.ts';
import { requireDay } from './units.ts';

type NewCost = Pick<UnitCostEntry, 'kind' | 'expected' | 'amount' | 'legalEntityId' | 'date'> & {
  source: UnitCostEntry['source'];
  note?: string;
};

function addEntry(s: Store, u: Unit, holdingId: string | undefined, i: NewCost): string {
  exactAmount(i.amount.amount);
  const holding = holdingFor(u.holdings, i.date, holdingId);
  const currency = s.currencyOf(holding.legalEntityId);
  const base = i.amount.currency === currency ? i.amount : s.convert(i.amount, currency, i.date);
  const id = s.newId();
  u.costs.push({
    id,
    unitId: u.id,
    holdingId: holding.id,
    kind: i.kind,
    expected: i.expected,
    amount: { ...i.amount },
    base: base && { ...base },
    date: i.date,
    legalEntityId: i.legalEntityId,
    source: { ...i.source },
    reverses: null,
    reversed: false,
    note: i.note ?? null,
    at: s.now().toISOString(),
  });
  s.wrote(id);
  s.emit('unit.cost.added', { unitId: u.id, costId: id });
  return id;
}

function takeBack(s: Store, u: Unit, entry: UnitCostEntry, note?: string): string {
  const back = reverseOf(entry, { id: s.newId(), at: s.now().toISOString(), note });
  entry.reversed = true;
  u.costs.push(back);
  s.wrote(back.id);
  s.emit('unit.cost.added', { unitId: u.id, costId: back.id });
  return back.id;
}

export function addCost(s: Store, i: Parameters<UnitsApi['addUnitCost']>[1]) {
  const u = s.unit(i.unitId);
  const expected = i.expected ?? false;
  if (i.kind === 'purchase' && !expected) throw new UnitRefusal('purchase_has_its_own_way');
  requireDay(i.date);
  const id = addEntry(s, u, i.holdingId, { ...i, expected });
  s.settle(u);
  return { id, repeated: false };
}

type PurchaseInput = Parameters<UnitsApi['setUnitPurchaseCost']>[1];

export function setPurchase(s: Store, i: PurchaseInput) {
  const u = s.unit(i.unitId);
  requireDay(i.date);
  if (i.amount) exactAmount(i.amount.amount);
  const holding = holdingFor(u.holdings, i.date, i.holdingId);
  const purchases = u.costs.filter(
    (c) => c.holdingId === holding.id && c.kind === 'purchase' && !c.expected,
  );
  if (i.by === 'import' && purchases.length > 0) throw new UnitRefusal('purchase_exists');
  const standing = purchases.find(stands);
  if (standing && i.amount && sameCost(standing, i.amount, i.source)) {
    return { costId: standing.id, repeated: true };
  }
  if (!standing && !i.amount) return { costId: null, repeated: true };
  if (standing) takeBack(s, u, standing);
  const costId =
    i.amount &&
    addEntry(s, u, holding.id, { ...i, kind: 'purchase', expected: false, amount: i.amount });
  s.settle(u);
  return { costId, repeated: false };
}

function sameCost(entry: UnitCostEntry, amount: Money, source: PurchaseInput['source']): boolean {
  return (
    entry.amount.amount === amount.amount &&
    entry.amount.currency === amount.currency &&
    entry.source.typeId === source.typeId &&
    entry.source.id === source.id &&
    entry.source.line === source.line
  );
}

export function reverseCost(s: Store, i: Parameters<UnitsApi['reverseUnitCost']>[1]) {
  const u = [...s.data.units.values()].find((o) => o.costs.some((c) => c.id === i.costId));
  const entry = u?.costs.find((c) => c.id === i.costId);
  if (!u || !entry) throw new UnitRefusal('not_found');
  if (entry.kind === 'purchase' && !entry.expected) {
    throw new UnitRefusal('purchase_has_its_own_way');
  }
  const id = takeBack(s, u, entry, i.note);
  s.settle(u);
  return { id, repeated: false };
}

export function openSale(s: Store, i: Parameters<UnitsApi['openSalePeriod']>[1]) {
  const u = s.unit(i.unitId);
  const day = requireDay(i.onDate);
  const already = openPeriod(u);
  if (already) return { id: already.id, repeated: true };
  const open = openHolding(u);
  if (!open || !isOurs(open.kind)) throw new UnitRefusal('holding_unknown');
  if (day < open.from) throw new UnitRefusal('day_before_last');
  const { id } = newPeriod(s, u, open, day);
  s.settle(u);
  return { id, repeated: false };
}

/**
 * The period of the sale that is being closed when none is open: `null` when there is none yet. With
 * `internal`, also after the unit has gone on to the sister entity.
 */
function periodOfSale(u: Unit, internal: boolean): Period | null {
  if (saleNow(u) === 'sold_waiting') return lastSaleOf(u, openHolding(u)?.id);
  const ours = lastOwnHolding(u.holdings);
  const handed = u.f.state === 'sold' || u.f.state === 'delivered';
  const here = handed ? lastSaleOf(u, ours?.id) : null;
  if (here || !internal || !ours) return here;
  // Only the holding right before: with a customer in between, its sale was another one.
  const before = u.holdings.slice(0, u.holdings.indexOf(ours)).findLast((h) => !h.undone);
  if (!before || !isOurs(before.kind) || before.legalEntityId === ours.legalEntityId) return null;
  const sale = lastSaleOf(u, before.id);
  return sale && !sale.salePrice ? sale : null;
}

export function closeSale(s: Store, i: Parameters<UnitsApi['closeSalePeriod']>[1]) {
  const u = s.unit(i.unitId);
  const day = requireDay(i.onDate);
  if (i.price) requirePrice(i.price);
  const open = openPeriod(u);
  const sale = { day, price: i.price, internal: i.internal };
  if (i.reason !== 'sold') {
    if (!open) return { closed: false };
    endPeriod(s, u, open, i.reason, day);
  } else if (open) {
    writeSale(s, u, open, sale);
  } else {
    const found = periodOfSale(u, i.internal ?? false);
    if (found?.salePrice) return { closed: false };
    const holding = openHolding(u);
    if (found) writeSale(s, u, found, sale);
    else if (holding && isOurs(holding.kind)) {
      writeSale(s, u, newPeriod(s, u, holding, day), sale);
    } else return { closed: false };
  }
  s.settle(u);
  return { closed: true };
}

export function setPrice(s: Store, i: Parameters<UnitsApi['setSalePrice']>[1]) {
  const u = [...s.data.units.values()].find((o) => o.sales.some((p) => p.id === i.periodId));
  const period = u?.sales.find((p) => p.id === i.periodId);
  if (!u || !period) throw new UnitRefusal('not_found');
  if (period.undone || period.endReason !== 'sold') throw new UnitRefusal('not_sold');
  requirePrice(i.price);
  const current = period.salePrice;
  if (current && i.price.currency !== current.currency) throw new UnitRefusal('other_currency');
  if (!current || i.was.amount !== current.amount || i.was.currency !== current.currency) {
    throw new UnitRefusal('price_changed');
  }
  if (i.price.amount === current.amount) return { changed: false };
  period.salePrice = { ...i.price };
  const last = u.sales.findLast((p) => p.endReason === 'sold' && !p.undone);
  if (last === period) u.f.sale_price = period.salePrice;
  s.emit('unit.sale.changed', { unitId: u.id, periodId: period.id });
  return { changed: true };
}

export function askedPrice(s: Store, unitId: string, price: Money | null): void {
  const u = s.unit(unitId);
  u.f.asked_price = price && { ...price };
  u.f.asked_price_changed_on = s.today(u.f.legal_entity);
  const open = openPeriod(u);
  if (open) {
    open.lastPrice = price && { ...price };
    open.firstPrice ??= price && { ...price };
  }
  s.emit('unit.price.changed', { unitId });
}
