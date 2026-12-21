// Matching of invoice lines against order lines (design part 17, D11 and section 4.1, rule 2).
// Everything is exact `bigint`: cross multiplication, no division, no `Number`. No function changes
// its input; every object result is a new object.
import type { LineQty } from './lines.ts';
import { PurchaseMathError, parsePercent } from './math.ts';

/** Three-way matches an invoice against what was received; two-way against what was ordered. */
export type MatchPolicy = 'three_way' | 'two_way';

/** One supplier-invoice or credit line linked to an order line. */
export interface MatchInput {
  policy: MatchPolicy;
  /** The order line's goods entered stock (`received_value_base` not null). */
  stock: boolean;
  line: LineQty;
  /** Signed quantity scaled by 10^6: below 0 for a credit. */
  qty: bigint;
  /** Minor units. */
  orderUnitPrice: bigint;
  /** A percentage; `null` is 0. */
  orderDiscount: string | null;
  /** Minor units. */
  unitPrice: bigint;
  /** A percentage; `null` is 0. */
  discount: string | null;
  quantityTolerance: string;
  priceTolerance: string;
}

export type MatchResult =
  | { ok: true; issue: null | 'quantity' | 'price'; after: LineQty }
  | { ok: false; code: 'not_received'; available: bigint };

export type MatchState = 'matched' | 'variance' | 'unmatched';

/** 100 % as parsed by `parsePercent` (value × 10^4). */
const HUNDRED = 1_000_000n;

function abs(n: bigint): bigint {
  return n < 0n ? -n : n;
}

/**
 * Matches one invoice or credit line (rule 2), in this order (a policy other than `'three_way'` or
 * `'two_way'` throws `PurchaseMathError('out_of_range')` first, as `toInvoice` does):
 * 1. both tolerances and both discounts are parsed first, for every line, so a bad setting throws
 *    `PurchaseMathError` even on a credit;
 * 2. `invoicedAfter = max(0, invoiced + qty)`: a credit never takes the invoiced quantity below 0
 *    (the excess is not applied);
 * 3. a stock line refuses an invoice (`qty > 0`) that takes `invoicedAfter` beyond `received`,
 *    under either policy: `{ ok: false, code: 'not_received', available: received − invoiced }`.
 *    A credit or a zero quantity is never refused, even on a stock line already invoiced beyond
 *    what was received (a two-way invoice before the goods);
 * 4. a credit raises no issue;
 * 5. issue `'quantity'` when `invoicedAfter > limit × (1 + tolerance)`, `limit` being `received`
 *    (three-way) or `ordered − cancelled` (two-way);
 * 6. else issue `'price'` when the net unit prices `price × (100 % − discount)` differ by more than
 *    the price tolerance of the order's net price. The quantity issue wins when both apply.
 */
export function matchLine(m: MatchInput): MatchResult {
  if (m.policy !== 'three_way' && m.policy !== 'two_way')
    throw new PurchaseMathError('out_of_range');
  const quantityTolerance = parsePercent(m.quantityTolerance);
  const priceTolerance = parsePercent(m.priceTolerance);
  const orderDiscount = m.orderDiscount === null ? 0n : parsePercent(m.orderDiscount);
  const discount = m.discount === null ? 0n : parsePercent(m.discount);

  const sum = m.line.invoiced + m.qty;
  const invoicedAfter = sum < 0n ? 0n : sum;

  if (m.stock && m.qty > 0n && invoicedAfter > m.line.received) {
    return { ok: false, code: 'not_received', available: m.line.received - m.line.invoiced };
  }

  const after: LineQty = { ...m.line, invoiced: invoicedAfter };
  if (m.qty < 0n) return { ok: true, issue: null, after };

  const limit = m.policy === 'three_way' ? m.line.received : m.line.ordered - m.line.cancelled;
  if (invoicedAfter * HUNDRED > limit * (HUNDRED + quantityTolerance)) {
    return { ok: true, issue: 'quantity', after };
  }

  const invoiceNet = m.unitPrice * (HUNDRED - discount);
  const orderNet = m.orderUnitPrice * (HUNDRED - orderDiscount);
  if (abs(invoiceNet - orderNet) * HUNDRED > orderNet * priceTolerance) {
    return { ok: true, issue: 'price', after };
  }
  return { ok: true, issue: null, after };
}

/**
 * The match state of one invoice (D11): `'unmatched'` when no line is linked to an order line (an
 * empty list too), else `'variance'` when any line has an issue, else `'matched'`.
 */
export function matchStateOf(
  lines: readonly { linked: boolean; issue: string | null }[],
): MatchState {
  if (!lines.some((l) => l.linked)) return 'unmatched';
  if (lines.some((l) => l.issue !== null)) return 'variance';
  return 'matched';
}
