// The sale periods of the stand-in: the times a unit was on sale, and what a sale leaves on the unit.
import { UnitRefusal } from '../refusal.ts';
import type { Money, UnitHolding } from '../types.ts';
import { isOurs, openHolding, openPeriod, type Period, type Store, type Unit } from './store.ts';

/** `UnitRefusal`: `amount_invalid`. */
export function requirePrice(price: Money): void {
  if (!Number.isSafeInteger(price.amount) || price.amount <= 0) {
    throw new UnitRefusal('amount_invalid');
  }
}

function changed(s: Store, u: Unit, p: Period): void {
  s.emit('unit.sale.changed', { unitId: u.id, periodId: p.id });
}

export function newPeriod(s: Store, u: Unit, holding: UnitHolding, day: string): Period {
  const asked = (u.f.asked_price as Money | null) ?? null;
  const period: Period = {
    id: s.newId(),
    unitId: u.id,
    holdingId: holding.id,
    from: day,
    to: null,
    endReason: null,
    internal: false,
    undone: false,
    soldOn: null,
    firstPrice: asked,
    lastPrice: asked,
    salePrice: null,
    closedSeq: 0,
  };
  u.sales.push(period);
  s.wrote(period.id);
  changed(s, u, period);
  return period;
}

export function endPeriod(
  s: Store,
  u: Unit,
  p: Period,
  reason: 'withdrawn' | 'other',
  day: string,
): void {
  p.to = day < p.from ? p.from : day;
  p.endReason = reason;
  p.closedSeq = s.next();
  changed(s, u, p);
}

/**
 * Writes the sale into a period: an open one ends now; one that ended as sold without a price keeps the time
 * it was closed.
 */
export function writeSale(
  s: Store,
  u: Unit,
  p: Period,
  i: { day: string; price?: Money; internal?: boolean },
): void {
  if (p.endReason !== 'sold') p.closedSeq = s.next();
  if (p.from > i.day) p.from = i.day;
  p.to = i.day;
  p.endReason = 'sold';
  p.soldOn = i.day;
  p.internal = i.internal ?? false;
  if (i.price) p.salePrice = { ...i.price };
  u.f.sold_on = i.day;
  u.f.sold_internally = p.internal;
  u.f.sale_price = p.salePrice ?? null;
  changed(s, u, p);
}

export function emptySale(u: Unit): void {
  u.f.sale_price = null;
  u.f.sold_on = null;
  u.f.sold_internally = null;
}

/** The sale did not happen: the period stays and counts for nothing. */
export function undoPeriod(s: Store, u: Unit, p: Period): void {
  p.undone = true;
  emptySale(u);
  changed(s, u, p);
}

/**
 * An open period after the holder changed: it is withdrawn when the unit has left our hands, and moves to
 * the new holding of ours otherwise, so that price and costs stay of one holding.
 */
export function followHolding(s: Store, u: Unit, day: string): void {
  const period = openPeriod(u);
  if (!period) return;
  const open = openHolding(u);
  if (!open || !isOurs(open.kind)) {
    endPeriod(s, u, period, 'withdrawn', day);
  } else if (open.id !== period.holdingId) {
    endPeriod(s, u, period, 'other', day);
    newPeriod(s, u, open, day);
  }
}
