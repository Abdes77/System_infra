// The amounts at the border to Stripe (TUI08S13a): Stripe's minor units against those of
// `@erp/money`, for every currency either of them has. The two lists below are Stripe's page
// https://docs.stripe.com/currencies as it was on 24 December 2026.
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import { describe, expect, it } from 'vitest';
import {
  fromStripe,
  previewChange,
  STRIPE_DIGITS,
  StripeCurrencyError,
  toStripe,
} from '../../src/billing/index.ts';
import { answers, line, NOW, preview } from './preview-support.ts';

/** "Supported presentment currencies": "two-decimal currencies unless otherwise specified". */
const ON_THE_PAGE = `USD AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BIF BMD BND BOB BRL BSD
  BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CVE CZK DJF DKK DOP DZD EGP ETB EUR FJD FKP GBP GEL GIP
  GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS INR ISK JMD JPY KES KGS KHR KMF KRW KYD KZT LAK LBP LKR
  LRD LSL MAD MDL MGA MKD MMK MNT MOP MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD PAB PEN PGK
  PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SEK SGD SHP SLE SOS SRD STD SZL THB TJS TOP TRY
  TTD TWD TZS UAH UGX UYU UZS VND VUV WST XAF XCD XCG XOF XPF YER ZAR ZMW`.split(/\s+/);
/** "Zero-decimal currencies". */
const ZERO_DECIMAL =
  'BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF UGX VND VUV XAF XOF XPF'.split(' ');
/** "Special cases": to be represented "as a two-decimal value". */
const AS_TWO_DECIMAL = ['ISK', 'UGX'];

/** What the page says of a currency; null when it does not have it. */
const pageDigits = (code: string): number | null => {
  if (AS_TWO_DECIMAL.includes(code)) return 2;
  if (ZERO_DECIMAL.includes(code)) return 0;
  return ON_THE_PAGE.includes(code) ? 2 : null;
};

/** Where Stripe counts in hundredths and `@erp/money` in whole units. */
const DIFFERENT = 'AFN ALL COP HUF IDR ISK LAK LBP MMK PKR SOS UGX YER'.split(' ');
/** Not at Stripe, and not a currency of two digits in `@erp/money`. */
const UNKNOWN = 'BHD CLF IQD IRR JOD KPW KWD LYD OMR SLL SYP TND UYI UYW'.split(' ');

describe('the units of Stripe and of @erp/money', () => {
  it.each(DIFFERENT)('%s: hundredths at Stripe, whole units here, both ways', (code) => {
    expect(fromStripe(299_000, code.toLowerCase(), 'up')).toBe(2990);
    expect(fromStripe(299_000, code.toLowerCase(), 'down')).toBe(2990);
    expect(toStripe(2990, code)).toBe(299_000);
  });

  it.each(ZERO_DECIMAL.filter((code) => code !== 'UGX'))(
    '%s: whole units on both sides, both ways',
    (code) => {
      expect(fromStripe(500, code.toLowerCase(), 'up')).toBe(500);
      expect(toStripe(500, code)).toBe(500);
    },
  );

  // TWD is a special case of the page only for payouts; charges have two decimals.
  it.each(['TWD', 'EUR', 'USD', 'SEK'])('%s: hundredths on both sides, both ways', (code) => {
    expect(fromStripe(80_045, code.toLowerCase(), 'up')).toBe(80_045);
    expect(toStripe(80_045, code)).toBe(80_045);
  });

  it.each(UNKNOWN)('%s: no amount is said, because Stripe does not list it', (code) => {
    expect(() => fromStripe(1000, code.toLowerCase(), 'up')).toThrow(StripeCurrencyError);
    expect(() => toStripe(1000, code)).toThrow(StripeCurrencyError);
  });

  it('no currency of @erp/money or of the page is missing from the comparison', () => {
    const all = [...new Set([...CURRENCY_CODES, ...ON_THE_PAGE, ...Object.keys(STRIPE_DIGITS)])];
    const wrong: string[] = [];
    const different: string[] = [];
    const unknown: string[] = [];
    for (const code of all) {
      const page = pageDigits(code);
      const ours = currencyDigits(code);
      // A currency the page does not have has the page's default, two, only when we agree.
      const expected = page ?? (ours === 2 ? 2 : null);
      const said = Object.hasOwn(STRIPE_DIGITS, code) ? STRIPE_DIGITS[code] : 2;
      if (said !== expected) wrong.push(code);
      if (expected === null) unknown.push(code);
      else if (expected !== ours) different.push(code);
    }
    expect(wrong).toEqual([]);
    expect(different.sort()).toEqual(DIFFERENT);
    expect(unknown.sort()).toEqual(UNKNOWN);
  });

  it('a part of a unit is never said as less to pay, or as more credit, than it is', () => {
    expect(fromStripe(1045, 'huf', 'up')).toBe(11);
    expect(fromStripe(1045, 'huf', 'down')).toBe(10);
  });
});

describe('a preview in such a currency', () => {
  const input = {
    customerId: 'cus_1',
    subscriptionId: 'sub_1',
    itemId: 'si_1',
    priceId: 'price_new',
    quantity: 1,
    periodEnd: NOW + 1000,
    prorationDate: NOW,
  };

  it('says what is due, the credit and what comes next in the units of @erp/money', async () => {
    const up = answers(
      preview([line(-100_000, NOW, { proration: true }), line(250_050, NOW, { proration: true })], {
        currency: 'huf',
      }),
      preview(
        [
          line(-100_000, NOW, { proration: true }),
          line(250_050, NOW, { proration: true }),
          line(500_000, NOW + 1000),
        ],
        { currency: 'huf' },
      ),
    );
    expect(await previewChange(input, up)).toEqual({
      dueNow: { amount: 1501, currency: 'huf' },
      next: { amount: 5000, currency: 'huf', at: NOW + 1000 },
      prorationDate: NOW,
    });
    const down = answers(
      preview([line(-100_050, NOW, { proration: true }), line(500_000, NOW + 1000)], {
        currency: 'huf',
      }),
    );
    expect(
      await previewChange({ ...input, prorationBehavior: 'create_prorations' }, down),
    ).toMatchObject({
      dueNow: { amount: 0, currency: 'huf' },
      credit: { amount: 1000, currency: 'huf' },
      next: { amount: 4000, currency: 'huf' },
    });
  });

  it('is refused when nothing says what the amounts mean', async () => {
    const kwd = answers(preview([line(1000, NOW + 1000)], { currency: 'kwd' }));
    await expect(
      previewChange({ ...input, prorationBehavior: 'create_prorations' }, kwd),
    ).rejects.toThrow(StripeCurrencyError);
  });
});
