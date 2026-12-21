// The slow reference of KP1 (design part 17, section 9): rules 1 to 3 of section 4.1 and the
// settled rules of the T17PS03 brief written again with exact fractions, not from `src`. It
// imports nothing from the package. Quantities come in and go out as `bigint` scaled by 10^6, but
// inside they are fractions of one unit; amounts are minor units; percentages are decimal texts.
// It has the same function names and shapes as the package so that `sequence-compare.ts` can run
// both through one driver. Unlike the package it does not validate its inputs beyond what the
// rules need: the generated sequences hold only well-formed settings.
import { Frac } from './fraction.ts';

export type RefPolicy = 'three_way' | 'two_way';

export interface RefLine {
  ordered: bigint;
  cancelled: bigint;
  received: bigint;
  invoiced: bigint;
}

export interface RefMatchInput {
  policy: RefPolicy;
  stock: boolean;
  line: RefLine;
  qty: bigint;
  orderUnitPrice: bigint;
  orderDiscount: string | null;
  unitPrice: bigint;
  discount: string | null;
  quantityTolerance: string;
  priceTolerance: string;
}

export interface RefGrniInput {
  receivedQty: bigint;
  receivedValue: bigint;
  invoicedBefore: bigint;
  clearedBefore: bigint;
  qty: bigint;
  netBase: bigint;
}

const SCALE = 1_000_000n;
const ZERO = Frac.of(0n);
const ONE = Frac.of(1n);
const HUNDRED = Frac.of(100n);

/** A scaled quantity as a fraction of one unit. */
function units(q: bigint): Frac {
  return Frac.of(q, SCALE);
}

/** A fraction of one unit back as a scaled quantity (it must be a whole number of 10^-6). */
function scaled(f: Frac): bigint {
  return f.mul(Frac.of(SCALE)).toBigInt();
}

function maxZero(f: Frac): Frac {
  return f.cmp(ZERO) < 0 ? ZERO : f;
}

function percent(text: string | null): Frac {
  return text === null ? ZERO : Frac.fromDecimal(text).div(HUNDRED);
}

/** What the line may still receive. */
function stillOpen(l: RefLine): Frac {
  return units(l.ordered).sub(units(l.cancelled)).sub(units(l.received));
}

export function openQuantity(l: RefLine): bigint {
  return scaled(maxZero(stillOpen(l)));
}

/** Rule 1: a receipt must be positive and must not take received beyond ordered − cancelled. */
export function checkReceipt(
  l: RefLine,
  qty: bigint,
):
  | { ok: true; after: RefLine }
  | { ok: false; code: 'over_receipt' | 'quantity_positive'; available: bigint } {
  const q = units(qty);
  const available = scaled(stillOpen(l));
  if (q.cmp(ZERO) <= 0) return { ok: false, code: 'quantity_positive', available };
  const receivedAfter = units(l.received).add(q);
  if (receivedAfter.cmp(units(l.ordered).sub(units(l.cancelled))) > 0) {
    return { ok: false, code: 'over_receipt', available };
  }
  return {
    ok: true,
    after: {
      ordered: l.ordered,
      cancelled: l.cancelled,
      received: scaled(receivedAfter),
      invoiced: l.invoiced,
    },
  };
}

/** Rule 1: a reversal must not leave less received than invoiced. */
export function checkReceiptReversal(
  l: RefLine,
  qty: bigint,
): { ok: true; after: RefLine } | { ok: false; code: 'already_invoiced'; available: bigint } {
  const q = units(qty);
  if (q.cmp(ZERO) <= 0) throw new Error('reference: a reversal of nothing');
  const receivedAfter = units(l.received).sub(q);
  if (receivedAfter.cmp(units(l.invoiced)) < 0) {
    return {
      ok: false,
      code: 'already_invoiced',
      available: scaled(units(l.received).sub(units(l.invoiced))),
    };
  }
  return {
    ok: true,
    after: {
      ordered: l.ordered,
      cancelled: l.cancelled,
      received: scaled(receivedAfter),
      invoiced: l.invoiced,
    },
  };
}

/** Rule 1: none when nothing is received, full when every line has what it may receive. */
export function receiptStateOf(lines: readonly RefLine[]): 'none' | 'partial' | 'full' {
  if (lines.every((l) => units(l.received).cmp(ZERO) === 0)) return 'none';
  const full = lines.every(
    (l) => units(l.received).cmp(units(l.ordered).sub(units(l.cancelled))) >= 0,
  );
  return full ? 'full' : 'partial';
}

/** Rule 1, the three-way view: invoiced against received. */
export function invoiceStateOf(lines: readonly RefLine[]): 'none' | 'partial' | 'full' {
  if (lines.every((l) => units(l.invoiced).cmp(ZERO) === 0)) return 'none';
  const full = lines.every((l) => units(l.invoiced).cmp(units(l.received)) >= 0);
  return full ? 'full' : 'partial';
}

export function toInvoice(l: RefLine, policy: RefPolicy): bigint {
  const limit =
    policy === 'three_way' ? units(l.received) : units(l.ordered).sub(units(l.cancelled));
  return scaled(maxZero(limit.sub(units(l.invoiced))));
}

/** The net unit price `price × (1 − discount/100)`, in minor units, exact. */
function netPrice(price: bigint, discount: string | null): Frac {
  return Frac.of(price).mul(ONE.sub(percent(discount)));
}

/** Rule 2 and the T17PS03 order of checks. */
export function matchLine(
  m: RefMatchInput,
):
  | { ok: true; issue: null | 'quantity' | 'price'; after: RefLine }
  | { ok: false; code: 'not_received'; available: bigint } {
  const q = units(m.qty);
  const invoiced = units(m.line.invoiced);
  const received = units(m.line.received);
  const invoicedAfter = maxZero(invoiced.add(q));
  const raising = q.cmp(ZERO) > 0;
  if (m.stock && raising && invoicedAfter.cmp(received) > 0) {
    return { ok: false, code: 'not_received', available: scaled(received.sub(invoiced)) };
  }
  const after: RefLine = {
    ordered: m.line.ordered,
    cancelled: m.line.cancelled,
    received: m.line.received,
    invoiced: scaled(invoicedAfter),
  };
  if (q.cmp(ZERO) < 0) return { ok: true, issue: null, after };

  const limit =
    m.policy === 'three_way' ? received : units(m.line.ordered).sub(units(m.line.cancelled));
  const quantityLimit = limit.mul(ONE.add(percent(m.quantityTolerance)));
  if (invoicedAfter.cmp(quantityLimit) > 0) return { ok: true, issue: 'quantity', after };

  const invoicePrice = netPrice(m.unitPrice, m.discount);
  const orderPrice = netPrice(m.orderUnitPrice, m.orderDiscount);
  const allowed = orderPrice.mul(percent(m.priceTolerance));
  if (invoicePrice.sub(orderPrice).abs().cmp(allowed) > 0) {
    return { ok: true, issue: 'price', after };
  }
  return { ok: true, issue: null, after };
}

/** The exact share of the received value that `invoicedAfter` stands for, before rounding. */
export function exactCleared(
  invoicedAfter: bigint,
  receivedValue: bigint,
  receivedQty: bigint,
): Frac {
  if (receivedQty === 0n) return ZERO;
  return units(invoicedAfter).mul(Frac.of(receivedValue)).div(units(receivedQty));
}

/** Rule 3 (D12): the cumulative average, nothing invoiced first, then the full clear. */
export function grniClearing(i: RefGrniInput): {
  clearedAfter: bigint;
  grni: bigint;
  variance: bigint;
} {
  const invoicedAfter = units(i.invoicedBefore).add(units(i.qty));
  const receivedQty = units(i.receivedQty);
  if (invoicedAfter.cmp(ZERO) < 0 || invoicedAfter.cmp(receivedQty) > 0) {
    throw new Error('reference: invoiced after outside 0 to received');
  }
  let clearedAfter: bigint;
  if (invoicedAfter.cmp(ZERO) === 0) clearedAfter = 0n;
  else if (invoicedAfter.cmp(receivedQty) === 0) clearedAfter = i.receivedValue;
  else {
    clearedAfter = Frac.of(scaled(invoicedAfter) * i.receivedValue, i.receivedQty).roundHalfAway();
  }
  const grni = Frac.of(clearedAfter).sub(Frac.of(i.clearedBefore));
  return {
    clearedAfter,
    grni: grni.toBigInt(),
    variance: Frac.of(i.netBase).sub(grni).toBigInt(),
  };
}

/** The reference as one object with the package's function names. */
export const REFERENCE = {
  checkReceipt,
  checkReceiptReversal,
  matchLine,
  grniClearing,
  openQuantity,
  toInvoice,
  receiptStateOf,
  invoiceStateOf,
};
