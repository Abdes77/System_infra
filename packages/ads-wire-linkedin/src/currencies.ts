// The currencies and the digits of their minor unit. The wire imports nothing of ours, so the table
// stands here; a test of the server compares all of it with `@erp/money`, by which our minor units
// are counted: Node 22's CLDR, not the digits ISO 4217 prints (HUF, IDR, COP and IQD have none). No
// page of LinkedIn's names other decimals for a currency.
import type { WireContext } from './wire.ts';

const CODES: readonly (readonly [digits: number, codes: string])[] = [
  [
    0,
    `AFN ALL BIF CLP COP DJF GNF HUF IDR IQD IRR ISK JPY KMF KPW KRW LAK LBP MGA MMK PKR PYG RWF
    SLL SOS SYP UGX UYI VND VUV XAF XOF XPF YER`,
  ],
  [
    2,
    `AED AMD AOA ARS AUD AWG AZN BAM BBD BDT BMD BND BOB BOV BRL BSD BTN BWP BYN BZD CAD CDF CHE
    CHF CHW CNY COU CRC CUP CVE CZK DKK DOP DZD EGP ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GTQ GYD
    HKD HNL HTG ILS INR JMD KES KGS KHR KYD KZT LKR LRD LSL MAD MDL MKD MNT MOP MRU MUR MVR MWK MXN
    MXV MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK PHP PLN QAR RON RSD RUB SAR SBD SCR SDG SEK SGD
    SHP SLE SRD SSP STN SVC SZL THB TJS TMT TOP TRY TTD TWD TZS UAH USD USN UYU UZS VED VES WST XAD
    XAG XAU XBA XBB XBC XBD XCD XCG XDR XPD XPT XSU XUA ZAR ZMW ZWG`,
  ],
  [3, 'BHD JOD KWD LYD OMR TND'],
  [4, 'CLF UYW'],
];
const DIGITS: ReadonlyMap<string, number> = new Map(
  CODES.flatMap(([digits, codes]) => codes.split(/\s+/).map((code) => [code, digits] as const)),
);

/**
 * The digits of the context's currency, and the only way to them. A `TypeError` when the context
 * names others, or a currency nobody knows: every amount would be wrong by a power of ten.
 */
export function digitsOf({ currency, currencyDigits }: WireContext): number {
  const digits = DIGITS.get(currency);
  if (digits === undefined) throw new TypeError('The currency of the context is not known');
  if (digits !== currencyDigits) {
    throw new TypeError('The digits of the context are not those of its currency');
  }
  return digits;
}
