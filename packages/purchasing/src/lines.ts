// The quantities of an order line (design part 17, section 4.1, rule 1). Quantities are `bigint`
// scaled by 10^6. No function changes its input; every object result is a new object.
import type { MatchPolicy } from './match.ts';
import { PurchaseMathError } from './math.ts';

/** The four quantities of one order line. */
export interface LineQty {
  ordered: bigint;
  cancelled: bigint;
  received: bigint;
  invoiced: bigint;
}

/** The state of an order header, over all its lines. */
export type LineState = 'none' | 'partial' | 'full';

export type ReceiptCheck =
  | { ok: true; after: LineQty }
  | { ok: false; code: 'over_receipt' | 'quantity_positive'; available: bigint };

export type ReceiptReversalCheck =
  | { ok: true; after: LineQty }
  | { ok: false; code: 'already_invoiced'; available: bigint };

function atLeastZero(n: bigint): bigint {
  return n < 0n ? 0n : n;
}

/** What may still be received: `max(0, ordered − cancelled − received)`. */
export function openQuantity(l: LineQty): bigint {
  return atLeastZero(l.ordered - l.cancelled - l.received);
}

/**
 * A receipt of `qty` on the line. Refused with `quantity_positive` when `qty <= 0`, with
 * `over_receipt` when `received + qty > ordered − cancelled`; both refusals carry
 * `available = ordered − cancelled − received`.
 */
export function checkReceipt(l: LineQty, qty: bigint): ReceiptCheck {
  const available = l.ordered - l.cancelled - l.received;
  if (qty <= 0n) return { ok: false, code: 'quantity_positive', available };
  if (l.received + qty > l.ordered - l.cancelled) {
    return { ok: false, code: 'over_receipt', available };
  }
  return { ok: true, after: { ...l, received: l.received + qty } };
}

/**
 * The reversal of a posted receipt of `qty` (always positive, so `qty <= 0` throws
 * `PurchaseMathError('out_of_range')`). Refused with `already_invoiced` and
 * `available = received − invoiced` when `received − qty < invoiced`.
 */
export function checkReceiptReversal(l: LineQty, qty: bigint): ReceiptReversalCheck {
  if (qty <= 0n) throw new PurchaseMathError('out_of_range');
  if (l.received - qty < l.invoiced) {
    return { ok: false, code: 'already_invoiced', available: l.received - l.invoiced };
  }
  return { ok: true, after: { ...l, received: l.received - qty } };
}

/** The line closed: what is still open is cancelled (`cancelled + openQuantity(l)`). */
export function closeLine(l: LineQty): LineQty {
  return { ...l, cancelled: l.cancelled + openQuantity(l) };
}

/**
 * The receipt state of an order: `'none'` when no line received anything (an empty list too),
 * `'full'` when every line received at least `ordered − cancelled`, else `'partial'`.
 */
export function receiptStateOf(lines: readonly LineQty[]): LineState {
  if (lines.every((l) => l.received === 0n)) return 'none';
  if (lines.every((l) => l.received >= l.ordered - l.cancelled)) return 'full';
  return 'partial';
}

/**
 * The invoice state of an order in the three-way view (rule 1): `'none'` when no line is invoiced
 * (an empty list too), `'full'` when every line has `invoiced >= received`, else `'partial'`.
 * So `'full'` means "everything received is invoiced", not "the order is invoiced in full": a line
 * with nothing received and nothing invoiced does not stop `'full'`.
 */
export function invoiceStateOf(lines: readonly LineQty[]): LineState {
  if (lines.every((l) => l.invoiced === 0n)) return 'none';
  if (lines.every((l) => l.invoiced >= l.received)) return 'full';
  return 'partial';
}

/**
 * What may still be invoiced, never below 0: three-way `received − invoiced`, two-way
 * `ordered − cancelled − invoiced`. Any other policy throws `PurchaseMathError('out_of_range')`.
 */
export function toInvoice(l: LineQty, policy: MatchPolicy): bigint {
  if (policy === 'three_way') return atLeastZero(l.received - l.invoiced);
  if (policy === 'two_way') return atLeastZero(l.ordered - l.cancelled - l.invoiced);
  throw new PurchaseMathError('out_of_range');
}
