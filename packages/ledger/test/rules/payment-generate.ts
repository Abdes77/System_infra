// Generated payment sequences for the payment rule (track T18A's KPI KA2): repeatable for one seed.
// Each sequence is an invoice in a foreign currency of `A` whole minor units at rate `r0`, so its
// receivable is `round(A × r0)`; it is paid in 1 to 4 parts summing to `A`, each at its own rate
// `ri`: `bankBase = round(ai × ri)`, `clearedBase = round(ai × r0)`, rounded half away from zero,
// so cents often remain on the receivable. About one sequence in ten refunds one payment and then
// receives it again. Rates are whole ten-thousandths, so the rounding is exact integer arithmetic.
import type { PaymentPostingInput } from '../../src/index.ts';
import { int, pick, random } from '../helpers/random.ts';

export type PaymentSequence = {
  roles: Record<string, string>;
  customerId: string | null;
  receivable: number;
  payments: PaymentPostingInput[];
};

export const PAYMENT_SEED = 180_505;

const RATE_SCALE = 10_000;

const METHODS: readonly PaymentPostingInput['method'][] = ['bank', 'card', 'cash', 'other'];

/** `amount × rate / RATE_SCALE` rounded half away from zero; `amount` and `rate` are at least 0. */
function convert(amount: number, rate: number): number {
  return Math.floor((amount * rate + RATE_SCALE / 2) / RATE_SCALE);
}

/** The six roles besides receivables; some sequences put two of them on one account. */
function rolesOf(next: () => number): Record<string, string> {
  const roles: Record<string, string> = {
    bank: 'acc-1930',
    card: 'acc-1580',
    cash: 'acc-1910',
    other_payment: 'acc-1940',
    receivables: 'acc-1510',
    fx_gain: 'acc-3960',
    fx_loss: 'acc-7960',
  };
  const share = next();
  if (share < 0.1) roles.fx_loss = roles.fx_gain as string;
  else if (share < 0.2) roles.card = roles.bank as string;
  else if (share < 0.25) roles.fx_gain = roles.bank as string;
  return roles;
}

/** `count` positive parts summing to `total` (`total` is at least `count`). */
function split(next: () => number, total: number, count: number): number[] {
  const parts: number[] = [];
  let rest = total;
  for (let i = count; i > 1; i--) {
    const part = int(next, 1, rest - (i - 1));
    parts.push(part);
    rest -= part;
  }
  parts.push(rest);
  return parts;
}

/** `count` payment sequences; the same seed, the same list. */
export function generatePaymentSequences(seed: number, count: number): PaymentSequence[] {
  const next = random(seed);
  const out: PaymentSequence[] = [];
  for (let n = 0; n < count; n++) {
    const roles = rolesOf(next);
    const customerId = next() < 0.2 ? null : `cust-${int(next, 1, 500)}`;
    const parts = int(next, 1, 4);
    const amount =
      next() < 0.1 ? int(next, parts, 40) : int(next, Math.max(parts, 100), 10_000_000);
    // From 0.0010 (a yen) to 20.0000 (a strong currency) per minor unit of the base currency.
    const r0 = next() < 0.3 ? int(next, 10, 2_000) : int(next, 2_000, 200_000);
    const payments: PaymentPostingInput[] = [];
    for (const part of split(next, amount, parts)) {
      const ri = next() < 0.15 ? r0 : Math.max(1, Math.round(r0 * (0.9 + 0.2 * next())));
      const payment: PaymentPostingInput = {
        method: pick(next, METHODS),
        bankBase: convert(part, ri),
        clearedBase: convert(part, r0),
        customerId,
        refund: false,
      };
      if (payment.bankBase === 0 && payment.clearedBase === 0) continue;
      payments.push(payment);
    }
    if (payments.length > 0 && next() < 0.1) {
      const again = pick(next, payments);
      payments.push({ ...again, refund: true }, { ...again });
    }
    out.push({ roles, customerId, receivable: convert(amount, r0), payments });
  }
  return out;
}
