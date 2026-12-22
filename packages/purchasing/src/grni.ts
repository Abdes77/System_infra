// Goods received not invoiced (GRNI) cleared by invoice lines (design part 17, D12 and section 4.1,
// rule 3). Everything is exact `bigint`; amounts are minor units of the base currency, quantities
// are scaled by 10^6.
import { PurchaseMathError, roundDiv } from './math.ts';

export interface GrniInput {
  /** The order line's received quantity. */
  receivedQty: bigint;
  /** `received_value_base`: the sum of the stock values of its receipts. */
  receivedValue: bigint;
  /** The line's invoiced quantity before this line. */
  invoicedBefore: bigint;
  /** `grni_cleared_base` before this line. */
  clearedBefore: bigint;
  /** The quantity the line applied (`after.invoiced − line.invoiced` of `matchLine`), signed. */
  qty: bigint;
  /** The invoice line's net amount in the base currency (negative for a credit). */
  netBase: bigint;
}

export interface GrniClearing {
  clearedAfter: bigint;
  grni: bigint;
  variance: bigint;
}

/**
 * What one invoice or credit line on a stock line clears from GRNI, at the cumulative average of
 * the received value (D12). `invoicedAfter = invoicedBefore + qty` must lie in `0..receivedQty`,
 * else `PurchaseMathError('out_of_range')`. `clearedAfter` is `0` when `invoicedAfter` is 0 (checked
 * first, so nothing invoiced never clears anything), the whole `receivedValue` when `invoicedAfter`
 * equals `receivedQty`, else `roundDiv(invoicedAfter × receivedValue, receivedQty)` (half away from
 * zero). `grni = clearedAfter − clearedBefore`, `variance = netBase − grni`; a credit gives negative
 * results (the server turns the sign, 4.4).
 *
 * Re-averaging: after a receipt reversal the caller calls this with the received quantity and
 * value after the reversal, `invoicedBefore` and `clearedBefore` as they stand, `qty: 0n` and
 * `netBase: 0n`, and books the returned `grni` (its `variance` is `−grni`). That moves what was
 * cleared to the new average, and when the invoiced quantity equals the received quantity it
 * clears the whole rest, so a line received and invoiced in full leaves exactly 0 on GRNI.
 */
export function grniClearing(i: GrniInput): GrniClearing {
  const invoicedAfter = i.invoicedBefore + i.qty;
  if (invoicedAfter < 0n || invoicedAfter > i.receivedQty) {
    throw new PurchaseMathError('out_of_range');
  }
  let clearedAfter: bigint;
  if (invoicedAfter === 0n) clearedAfter = 0n;
  else if (invoicedAfter === i.receivedQty) clearedAfter = i.receivedValue;
  else clearedAfter = roundDiv(invoicedAfter * i.receivedValue, i.receivedQty);
  const grni = clearedAfter - i.clearedBefore;
  return { clearedAfter, grni, variance: i.netBase - grni };
}
