/**
 * The currencies this track charges in, and the smallest charge in each (Q41.509). Both come from
 * https://docs.stripe.com/currencies (read 22 December 2026).
 */
import { currencyDigits } from '@erp/money';

/**
 * Per currency, about what one US dollar buys, rounded up to 5, 10, 20, 50 and so on: the floor in
 * whole units. Stripe charges at least 0.50 USD or its worth, since our account settles in dollars,
 * and at least a minimum of its own in some currencies. An invoice below that is marked paid
 * without money, so the floor is about twice that, which leaves room for a falling rate.
 *
 * Only currencies are here whose minor unit at Stripe is that of `currencyDigits`. Left out are
 * AFN, ALL, COP, HUF, IDR, ISK, LAK, LBP, MMK, PKR, SOS, UGX and YER, which Stripe counts in
 * hundredths and we in whole units, and the withdrawn ANG and STD.
 */
const FLOOR_UNITS: Readonly<Record<number, string>> = {
  5: `USD AED AUD AWG AZN BAM BBD BMD BND BRL BSD BYN BZD CAD CHF EUR FJD FKP GBP GEL GIP ILS KYD
    MYR NZD PAB PEN PGK PLN QAR RON SAR SGD SHP TOP WST XCD XCG`,
  10: 'BOB CNY DKK GTQ HKD MAD MOP NOK SBD SEK TJS TTD',
  20: 'BWP LSL MDL MVR MXN NAD SCR SZL ZAR',
  50: 'CZK EGP HNL MUR NIO SLE SRD THB TWD UAH UYU ZMW',
  100: 'CVE DOP GMD INR KGS MKD MZN PHP RUB TRY',
  200: 'BDT DJF DZD ETB GYD HTG JMD JPY KES LRD NPR RSD VUV XPF',
  500: 'AMD KMF LKR',
  1000: 'CLP CRC KZT XAF XOF',
  2000: 'AOA ARS KRW MWK NGN RWF',
  5000: 'BIF CDF KHR MGA MNT TZS',
  10000: 'GNF PYG',
  20000: 'UZS',
  50000: 'VND',
};

const FLOORS: ReadonlyMap<string, number> = new Map(
  Object.entries(FLOOR_UNITS).flatMap(([units, codes]) =>
    codes.split(/\s+/).map((code) => [code, Number(units) * 10 ** currencyDigits(code)] as const),
  ),
);

/** Upper case. Every other currency is refused. */
export const FUNDS_CURRENCIES: ReadonlySet<string> = new Set(FLOORS.keys());

/** The smallest charge without tax, in minor units; one below it is not made and counts as 0. */
export function floorOf(currency: string): number {
  const floor = FLOORS.get(currency);
  if (floor === undefined) throw new RangeError('advertising is not charged in this currency');
  return floor;
}
