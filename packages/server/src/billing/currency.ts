// The one border between Stripe's amounts and the product's. Both count in "minor units", but not
// always in the same ones: `@erp/money` has the digits of CLDR, Stripe has its own. Every amount
// the billing code takes from Stripe, or gives to it, goes through this file.
//
// Source: https://docs.stripe.com/currencies (read on 24 December 2026).
// - "Currencies are two-decimal currencies unless otherwise specified."
// - "Zero-decimal currencies": BIF, CLP, DJF, GNF, JPY, KMF, KRW, MGA, PYG, RWF, UGX, VND, VUV,
//   XAF, XOF, XPF.
// - "Special cases": UGX and ISK are zero-decimal, but "you [must] represent it as a two-decimal
//   value"; HUF and TWD are zero-decimal "for payouts, even though you can charge two-decimal
//   amounts".
// - The page names no three-decimal currency, and its list of currencies has none of them.
import { currencyDigits } from '@erp/money';

/**
 * Stripe's digits of every currency whose digits are not 2 at Stripe or in `@erp/money`; a
 * currency that is not here has 2 on both sides. `null`: Stripe's page does not list the currency
 * and `@erp/money` gives it other digits than the page's default, so nothing says what an amount
 * would mean, and none is shown.
 */
export const STRIPE_DIGITS: Readonly<Record<string, 0 | 2 | null>> = Object.freeze({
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
  // Not at Stripe.
  BHD: null,
  CLF: null,
  IQD: null,
  IRR: null,
  JOD: null,
  KPW: null,
  KWD: null,
  LYD: null,
  OMR: null,
  SLL: null,
  SYP: null,
  TND: null,
  UYI: null,
  UYW: null,
});

/** An amount in a currency of which Stripe's page does not say what its amounts mean. */
export class StripeCurrencyError extends Error {
  constructor(currency: string) {
    super(`billing: Stripe does not list the currency ${currency}`);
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
 * customer is never told less to pay, or more credit, than Stripe makes of it.
 */
export function fromStripe(amount: number, currency: string, round: 'up' | 'down'): number {
  const ours = amount / unitsPerOurs(currency);
  return round === 'up' ? Math.ceil(ours) : Math.floor(ours);
}

/** An amount in the minor units of `@erp/money` as Stripe takes it. */
export function toStripe(amount: number, currency: string): number {
  return amount * unitsPerOurs(currency);
}
