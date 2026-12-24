// Stripe's decimals per currency and the two conversions at its border. The expected lists are written
// out here from https://docs.stripe.com/currencies (read on 24 December 2026), not read from the code.
import { CURRENCY_CODES, currencyDigits } from '@erp/money';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  fromStripeAmount,
  STRIPE_DECIMALS,
  StripeAmountError,
  type StripeAmountErrorCode,
  toStripeAmount,
} from '../../src/adapters/index.ts';

const codes = (text: string) => text.trim().split(/\s+/);

/** No decimals in `@erp/money`, two at Stripe: the whole difference between the two. */
const DIFFERENT = codes('AFN ALL COP HUF IDR ISK LAK LBP MMK PKR SOS UGX YER');
/** The zero-decimal list of the page without UGX, which its special case writes with two. */
const ZERO_AT_STRIPE = codes('BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF VND VUV XAF XOF XPF');
/** Known to `@erp/money`, but the page does not say their decimals: listed without them, or not listed. */
const UNKNOWN_AT_STRIPE = codes(`
  BHD JOD KWD OMR TND
  BOV BTN CHE CHW CLF COU CUP ERN GHS IQD IRR KPW LYD MRU MXV SDG SSP STN SVC SYP TMT USN UYI UYW
  VED VES XAD XAG XAU XBA XBB XBC XBD XDR XPD XPT XSU XUA ZWG`);

const refusal = (run: () => unknown): StripeAmountErrorCode | 'not refused' => {
  try {
    run();
  } catch (error) {
    if (error instanceof StripeAmountError) return error.code;
    throw error;
  }
  return 'not refused';
};

describe("Stripe's decimals", () => {
  it('has none for the zero-decimal list and two for every other currency it names', () => {
    const none = [...STRIPE_DECIMALS].filter(([, d]) => d === 0).map(([code]) => code);
    expect(none.sort()).toEqual([...ZERO_AT_STRIPE].sort());
    expect(new Set(STRIPE_DECIMALS.values())).toEqual(new Set([0, 2]));
    // The 134 currencies the page lists for every account country.
    expect(STRIPE_DECIMALS.size).toBe(134);
  });

  it('differs from @erp/money in exactly thirteen currencies, always two against none', () => {
    const different = [...STRIPE_DECIMALS].filter(([code, d]) => d !== currencyDigits(code));
    expect(different.map(([code]) => code).sort()).toEqual([...DIFFERENT].sort());
    for (const [code, d] of different) expect([d, currencyDigits(code)], code).toEqual([2, 0]);
  });

  it('knows every currency of @erp/money or refuses it by name', () => {
    const unknown = CURRENCY_CODES.filter((code) => !STRIPE_DECIMALS.has(code));
    expect([...unknown].sort()).toEqual([...UNKNOWN_AT_STRIPE].sort());
  });
});

describe('the conversions', () => {
  it.each(DIFFERENT)('%s: 5 of ours are 500 at Stripe, and back', (code) => {
    expect(toStripeAmount(5, code)).toBe(500);
    expect(toStripeAmount(-5, code)).toBe(-500);
    expect(fromStripeAmount(500, code)).toBe(5);
    expect(fromStripeAmount(-500, code.toLowerCase())).toBe(-5);
    for (const amount of [1, 50, 99, 101, -550]) {
      expect(
        refusal(() => fromStripeAmount(amount, code)),
        String(amount),
      ).toBe('amount_not_exact');
    }
  });

  it.each(ZERO_AT_STRIPE)('%s: the same whole amount on both sides', (code) => {
    expect(toStripeAmount(501, code)).toBe(501);
    expect(fromStripeAmount(501, code)).toBe(501);
  });

  it('a round trip gives the same minor units for every currency, or the currency is refused', async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...CURRENCY_CODES),
        fc.maxSafeInteger().map((n) => Math.trunc(n / 100) + 0),
        (code, minor) => {
          if (UNKNOWN_AT_STRIPE.includes(code)) {
            expect(refusal(() => toStripeAmount(minor, code))).toBe('amount_currency_unknown');
            expect(refusal(() => fromStripeAmount(minor, code))).toBe('amount_currency_unknown');
            return;
          }
          const there = toStripeAmount(minor, code);
          expect(there).toBe(DIFFERENT.includes(code) ? minor * 100 : minor);
          expect(fromStripeAmount(there, code)).toBe(minor);
        },
      ),
      { numRuns: 2_000 },
    );
  });

  it("an amount of Stripe's is converted exactly or refused, never rounded", async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...DIFFERENT), fc.maxSafeInteger(), (code, amount) => {
        if (amount % 100 === 0) {
          expect(toStripeAmount(fromStripeAmount(amount, code), code)).toBe(amount);
        } else {
          expect(refusal(() => fromStripeAmount(amount, code))).toBe('amount_not_exact');
        }
      }),
      { numRuns: 2_000 },
    );
  });

  it('refuses what is no safe integer, before or after', () => {
    for (const bad of [1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      expect(refusal(() => toStripeAmount(bad, 'USD'))).toBe('amount_out_of_range');
      expect(refusal(() => fromStripeAmount(bad, 'USD'))).toBe('amount_out_of_range');
    }
    expect(refusal(() => toStripeAmount(Number.MAX_SAFE_INTEGER, 'HUF'))).toBe(
      'amount_out_of_range',
    );
    expect(toStripeAmount(Number.MAX_SAFE_INTEGER, 'USD')).toBe(Number.MAX_SAFE_INTEGER);
  });

  it('refuses a code nobody knows, and its message names neither the amount nor the currency', () => {
    for (const code of ['XTS', '', 'constructor', 'US']) {
      expect(refusal(() => toStripeAmount(1, code))).toBe('amount_currency_unknown');
    }
    expect(() => fromStripeAmount(1234501, 'HUF')).toThrow(/^stripe: amount_not_exact$/);
  });
});
