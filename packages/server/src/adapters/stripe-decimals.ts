// The one table of how many decimals Stripe's API uses in an amount, per currency, and the two
// conversions between our minor units (`currencyDigits` of `@erp/money`) and Stripe's amounts. Every
// amount that crosses to or from Stripe goes through `toStripeAmount` or `fromStripeAmount`.
//
// Source: https://docs.stripe.com/currencies, read on 24 December 2026 (the lists of card currencies
// for all 45 account countries of the page, the zero-decimal list and the special cases). In short:
// two decimals unless the page says otherwise; none for the zero-decimal list; ISK and UGX have no
// decimals any more but are still written with two, always 00 (UGX stands in both lists, and the
// special case says how it is written); HUF and TWD have two for charges and must be whole for
// payouts only.
//
// A currency that is not in the table is refused, never guessed. That holds for those the page does
// not list at all, and for BHD, JOD, KWD, OMR and TND: the page lists them for accounts in the United
// Arab Emirates without saying how many decimals their amounts have (its general rule would make them
// two, its own description speaks of three-decimal currencies). Add one only from Stripe's word.
//
// `@erp/money` is not changed by this: what we store stays in our own minor units.
import { currencyDigits } from '@erp/money';

const NO_DECIMALS = 'BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF VND VUV XAF XOF XPF';

const TWO_DECIMALS =
  'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BRL BSD BWP BYN BZD CAD CDF CHF ' +
  'CNY COP CRC CVE CZK DKK DOP DZD EGP ETB EUR FJD FKP GBP GEL GIP GMD GTQ GYD HKD HNL HTG HUF IDR ' +
  'ILS INR ISK JMD KES KGS KHR KYD KZT LAK LBP LKR LRD LSL MAD MDL MKD MMK MNT MOP MUR MVR MWK MXN ' +
  'MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PKR PLN QAR RON RSD RUB SAR SBD SCR SEK SGD SHP ' +
  'SLE SOS SRD STD SZL THB TJS TOP TRY TTD TWD TZS UAH UGX USD UYU UZS WST XCD XCG YER ZAR ZMW';

/** Decimals of Stripe's amounts by upper-case currency code; a code that is missing is not known. */
export const STRIPE_DECIMALS: ReadonlyMap<string, number> = new Map([
  ...NO_DECIMALS.split(' ').map((code) => [code, 0] as const),
  ...TWO_DECIMALS.split(' ').map((code) => [code, 2] as const),
]);

/**
 * Why an amount was not converted: Stripe's decimals of the currency are not known, the amount has a
 * fraction the other side cannot hold, or it is no safe integer (before or after).
 */
export type StripeAmountErrorCode =
  | 'amount_currency_unknown'
  | 'amount_not_exact'
  | 'amount_out_of_range';

/** An amount that cannot be converted exactly; the message is the code and never names the amount. */
export class StripeAmountError extends Error {
  readonly code: StripeAmountErrorCode;

  constructor(code: StripeAmountErrorCode) {
    super(`stripe: ${code}`);
    this.name = 'StripeAmountError';
    this.code = code;
  }
}

/** `amount` with `from` decimals written with `to` decimals, exactly, or a `StripeAmountError`. */
function rescale(amount: number, from: number, to: number): number {
  if (!Number.isSafeInteger(amount)) throw new StripeAmountError('amount_out_of_range');
  const scaled = BigInt(amount) * 10n ** BigInt(to);
  const divisor = 10n ** BigInt(from);
  if (scaled % divisor !== 0n) throw new StripeAmountError('amount_not_exact');
  const result = Number(scaled / divisor);
  if (!Number.isSafeInteger(result)) throw new StripeAmountError('amount_out_of_range');
  return result;
}

/** Our decimals and Stripe's for a code in either case (Stripe writes it in lower case). */
function decimalsOf(currency: string): { ours: number; stripe: number } {
  const code = currency.toUpperCase();
  const stripe = STRIPE_DECIMALS.get(code);
  if (stripe === undefined) throw new StripeAmountError('amount_currency_unknown');
  return { ours: currencyDigits(code), stripe };
}

/** Our minor units as the amount Stripe expects; throws `StripeAmountError`, never rounds. */
export function toStripeAmount(minor: number, currency: string): number {
  const { ours, stripe } = decimalsOf(currency);
  return rescale(minor, ours, stripe);
}

/** An amount of Stripe's as our minor units; throws `StripeAmountError`, never rounds. */
export function fromStripeAmount(amount: number, currency: string): number {
  const { ours, stripe } = decimalsOf(currency);
  return rescale(amount, stripe, ours);
}
