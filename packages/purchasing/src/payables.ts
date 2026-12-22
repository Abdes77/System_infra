// Payment states and payment checks of supplier invoices (design part 17, section 4.1, rule 6).
// Amounts are `bigint` minor units of the invoice's currency.

export type PaymentState = 'open' | 'partial' | 'paid';

export type PaymentCheck =
  | { ok: true; openAfter: bigint }
  | { ok: false; code: 'amount_zero' | 'overpayment' | 'refund_exceeds' };

/**
 * The payment state of a posted supplier invoice. `total` is what was owed before any payment:
 * the invoice total minus what credit notes took off. So a credit note alone does not make an
 * invoice `'partial'`. `open` is what is still to pay; a negative `open` is money the supplier owes
 * back and counts as `'paid'`.
 */
export function paymentStateOf(total: bigint, open: bigint): PaymentState {
  if (open <= 0n) return 'paid';
  if (open >= total) return 'open';
  return 'partial';
}

/**
 * Checks a supplier payment (`amount > 0`) or a refund from the supplier (`amount < 0`) against the
 * open amount. A payment may not make the open amount negative; a refund may not make it positive.
 */
export function checkPayment(open: bigint, amount: bigint): PaymentCheck {
  if (amount === 0n) return { ok: false, code: 'amount_zero' };
  const openAfter = open - amount;
  if (amount > 0n && openAfter < 0n) return { ok: false, code: 'overpayment' };
  if (amount < 0n && openAfter > 0n) return { ok: false, code: 'refund_exceeds' };
  return { ok: true, openAfter };
}
