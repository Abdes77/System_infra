// The one place where a `WireContext` is made. The digits of the account's currency come from `@erp/money`
// and nowhere else: a wrong number sends or reads every amount ten or a hundred times too large or too
// small, and four of the five wires once trusted the number they were given (docs/DECISIONS.md, chain E,
// 25 December 2026). `currencyDigits` answers 2 for a code nobody knows, so `isCurrency` is asked first.
import type { AdsPlatform } from '@erp/ads';
import { CURRENCY_CODES, currencyDigits, isCurrency } from '@erp/money';
import type { AdsAccountRow } from '../accounts/rows.ts';
import type { WireContext } from '../wire.ts';
import { AdsRefusal } from './refuse.ts';

const codes = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));
const EVERY: ReadonlySet<string> = new Set(CURRENCY_CODES);

/**
 * The currencies each wire works in, with the digits of `@erp/money`; `context.test.ts` compares them with
 * the tables of the wires. In any other the wire would refuse each amount only while a request is built, or
 * call the answer unreadable.
 */
const TAKEN: Readonly<Record<AdsPlatform, ReadonlySet<string>>> = {
  google: EVERY,
  meta: codes(`AED ARS AUD BDT BHD BOB BRL CAD CHF CLP CNY COP CRC CZK DKK DZD EGP EUR GBP GTQ HKD HNL HUF
    IDR ILS INR ISK JOD JPY KES KRW MOP MXN MYR NGN NIO NOK NZD PEN PHP PKR PLN PYG QAR RON RSD RUB SAR
    SEK SGD THB TRY TWD UAH USD UYU VES VND ZAR`),
  microsoft: EVERY,
  tiktok:
    codes(`AED ALL AOA ARS AUD BAM BDT BHD BND BOB BRL BWP BYN CAD CHF CLP CNY COP CRC CZK DKK DZD
    EGP EUR GBP GHS GTQ GYD HKD HNL HUF IDR ILS INR IQD IRR ISK JOD JPY KES KHR KRW KWD KZT LAK LBP LKR
    LYD MAD MDL MKD MMK MNT MOP MUR MVR MWK MXN MYR NGN NIO NOK NPR NZD OMR PEN PHP PKR PLN PYG QAR RON
    RSD RUB SAR SDG SEK SGD SRD SSP SYP THB TND TRY TWD TZS UAH UGX USD UYU UZS VND XAF YER ZAR ZMW`),
  linkedin: EVERY,
  // Not built.
  amazon: new Set(),
};

/** The platforms whose accounts hang under a manager that a request names. */
const HAS_MANAGER: readonly AdsPlatform[] = ['google', 'microsoft', 'tiktok'];

export type ContextAccount = Pick<
  AdsAccountRow,
  'platform' | 'externalId' | 'parentExternalId' | 'identityId' | 'currency' | 'timeZone'
>;

/**
 * What a wire is told of the account. Throws an `AdsRefusal` before anything is sent or read:
 * `currency_unknown` for a currency that nobody knows or that the platform's wire does not take, `no_account`
 * for a row whose account does not exist at the platform yet.
 */
export function wireContext(account: ContextAccount, now: string): WireContext {
  const { platform, externalId, currency, timeZone, identityId } = account;
  if (!isCurrency(currency) || !TAKEN[platform].has(currency)) {
    throw new AdsRefusal('currency_unknown', 'currency');
  }
  if (externalId === null) throw new AdsRefusal('no_account', 'externalId');
  return {
    accountId: externalId,
    managerId: HAS_MANAGER.includes(platform) ? account.parentExternalId : null,
    currency,
    currencyDigits: currencyDigits(currency),
    timeZone,
    identityId,
    now,
  };
}
