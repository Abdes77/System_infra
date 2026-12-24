// The one border between Stripe's amounts and the product's. Both count in "minor units", but not
// always in the same ones: `@erp/money` has the digits of CLDR, Stripe has its own. An amount taken
// from Stripe, or given to it, goes through this file: billing, tax and credits share the one table.
//
// Source: https://docs.stripe.com/currencies (read on 24 December 2026).
// - "Currencies are two-decimal currencies unless otherwise specified."
// - "Zero-decimal currencies": BIF, CLP, DJF, GNF, JPY, KMF, KRW, MGA, PYG, RWF, UGX, VND, VUV,
//   XAF, XOF, XPF.
// - "Special cases": UGX and ISK are zero-decimal, but "you [must] represent it as a two-decimal
//   value"; HUF and TWD are zero-decimal "for payouts, even though you can charge two-decimal
//   amounts".
// - BHD, JOD, KWD, OMR and TND are on its list of presentment currencies only for an account in the
//   United Arab Emirates, and the page does not say how they are written. Two other pages of Stripe
//   do, as thousandths: support.stripe.com/questions/which-payments-methods-and-products-are-available-in-the-uae
//   ("charges in the following three-decimal currencies") and docs.stripe.com/global-payouts/payout-methods
//   ("1.000 KWD (`1000`)", "0.005 BHD (`5`)", "0.010 JOD (`10`)", "0.005 OMR (`5`)",
//   "0.001 TND (`1`)"). That is what `@erp/money` has, so these amounts pass as they are.
import { currencyDigits } from '@erp/money';

/**
 * Stripe's digits of every currency whose digits are not 2 at Stripe or in `@erp/money`; a
 * currency that is not here has 2 on both sides. `null`: Stripe's page lists the currency for no
 * country and `@erp/money` gives it other digits than the page's default, so nothing says what an
 * amount would mean, and none is shown.
 */
export const STRIPE_DIGITS: Readonly<Record<string, 0 | 2 | 3 | null>> = Object.freeze({
  // Zero-decimal on both sides.
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  MGA: 0,
  PYG: 0,
  RWF: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  // Two-decimal at Stripe, no digits in `@erp/money`: here the two differ.
  AFN: 2,
  ALL: 2,
  COP: 2,
  HUF: 2,
  IDR: 2,
  ISK: 2,
  LAK: 2,
  LBP: 2,
  MMK: 2,
  PKR: 2,
  SOS: 2,
  UGX: 2,
  YER: 2,
  // Three-decimal on both sides.
  BHD: 3,
  JOD: 3,
  KWD: 3,
  OMR: 3,
  TND: 3,
  // Not at Stripe.
  CLF: null,
  IQD: null,
  IRR: null,
  KPW: null,
  LYD: null,
  SLL: null,
  SYP: null,
  UYI: null,
  UYW: null,
});

/** An amount in a currency of which Stripe's page does not say what its amounts mean. */
export class StripeCurrencyError extends Error {
  constructor(currency: string) {
    super(`stripe: Stripe does not list the currency ${currency}`);
    this.name = 'StripeCurrencyError';
  }
}

/** How many of Stripe's units are one of ours (1 or 100). */
function unitsPerOurs(currency: string): number {
  const code = currency.toUpperCase();
  const digits = Object.hasOwn(STRIPE_DIGITS, code) ? STRIPE_DIGITS[code] : 2;
  if (digits === null || digits === undefined) throw new StripeCurrencyError(code);
  return 10 ** (digits - currencyDigits(code));
}

/**
 * An amount of Stripe in the minor units of `@erp/money`. Stripe can charge 10.45 HUF, which we
 * can only say as 10 or 11: `up` for what a customer pays, `down` for what they get, so that the
 * customer is never told less to pay, or more credit, than Stripe makes of it. `nearest` is for an
 * amount that is only recorded, such as a computed tax: a half goes away from zero, so that a
 * refund (a negative amount) rounds as the sale did.
 */
export function fromStripe(
  amount: number,
  currency: string,
  round: 'up' | 'down' | 'nearest',
): number {
  const ours = amount / unitsPerOurs(currency);
  if (round === 'up') return Math.ceil(ours);
  if (round === 'down') return Math.floor(ours);
  // Never -0, which is not equal to 0 in a comparison by Object.is.
  return Math.sign(ours) * Math.round(Math.abs(ours)) || 0;
}

/**
 * An amount in the minor units of `@erp/money` as Stripe takes it. Exact: Stripe's pages state no
 * rounding for the three-decimal currencies today, so whoever is the first to charge such an amount
 * checks in Stripe's test mode whether its last digit must be 0.
 */
export function toStripe(amount: number, currency: string): number {
  return amount * unitsPerOurs(currency);
}
