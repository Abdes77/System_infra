import { describe, expect, it } from 'vitest';
import { fromAmount, toAmount } from '../src/amount.ts';
import currency from '../src/vendor/currency.json' with { type: 'json' };
import { expectRefusal } from './refusal.ts';

const money = (code: string, currencyDigits: number) => ({ currency: code, currencyDigits });
const USD = money('USD', 2);
const JPY = money('JPY', 0);
const KWD = money('KWD', 3);

/** The amount tests; `windowType` is `typeof window` in the environment they are meant for. */
export function registerAmountTests(windowType: string): void {
  describe(`amounts (window: ${windowType})`, () => {
    it('runs in the environment it is meant for', () => {
      expect(typeof window).toBe(windowType);
    });

    it("has TikTok's table: 100 currencies, two decimals but for these", () => {
      const other = Object.entries(currency.digits).filter(([, digits]) => digits !== 2);
      expect(Object.keys(currency.digits)).toHaveLength(100);
      const whole = 'CLP HUF IDR ISK JPY KHR KRW PYG TWD UGX VND XAF'.split(' ');
      const three = 'IQD JOD KWD LYD TND'.split(' ');
      expect(Object.fromEntries(other)).toEqual({
        ...Object.fromEntries(whole.map((code) => [code, 0])),
        ...Object.fromEntries(three.map((code) => [code, 3])),
      });
    });

    it.each([
      [0, USD, '0'],
      [1, USD, '0.01'],
      [10, USD, '0.1'],
      [29, USD, '0.29'],
      [1_999, USD, '19.99'],
      [2_550, USD, '25.5'],
      [500_000, USD, '5000'],
      [99_999_999_999_999, USD, '999999999999.99'],
      [500, JPY, '500'],
      [1, KWD, '0.001'],
      [1_234, KWD, '1.234'],
      [2_000, money('HUF', 2), '20'],
      [150_000, money('IDR', 2), '1500'],
      [1_230, money('BHD', 3), '1.23'],
    ])('writes %i of %o as %s', (minor, ctx, text) => {
      expect(JSON.stringify(toAmount(minor, ctx))).toBe(text);
    });

    it('gives back every amount it wrote', () => {
      for (const ctx of [USD, JPY, KWD]) {
        for (let minor = 0; minor < 20_000; minor += 1) {
          const sent = JSON.parse(JSON.stringify(toAmount(minor, ctx)));
          if (fromAmount(sent, ctx, 'up') !== minor || fromAmount(sent, ctx, 'down') !== minor) {
            expect.fail(`${minor} ${ctx.currency} came back changed`);
          }
        }
      }
    });

    it('refuses what TikTok cannot state exactly', () => {
      for (const [minor, ctx] of [
        [2_050, money('HUF', 2)],
        [1, money('TWD', 2)],
        [1_234, money('BHD', 3)],
        [1_001, money('OMR', 3)],
        // Not in TikTok's table.
        [100, money('XXX', 2)],
        [100, money('usd', 2)],
        [100, money('constructor', 2)],
        // As a JSON number it would be one cent less.
        [Number.MAX_SAFE_INTEGER, USD],
      ] as const) {
        expectRefusal(() => toAmount(minor, ctx, 'dailyMinor'), 'amount_precision', 'dailyMinor');
      }
    });

    it('refuses minor units that are none', () => {
      const wrong = [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, '5' as never];
      for (const minor of wrong) {
        expectRefusal(() => toAmount(minor, USD), 'amount_invalid', 'amount');
      }
      for (const digits of [-1, 1.5, 5, Number.NaN]) {
        const ctx = money('USD', digits);
        expectRefusal(() => toAmount(1, ctx), 'amount_invalid', 'currencyDigits');
        expect(fromAmount('1', ctx, 'up')).toBeNull();
      }
    });

    it.each<[unknown, typeof USD, number, number]>([
      // value, currency, rounded up, rounded down
      [25.5, USD, 2_550, 2_550],
      ['25.50', USD, 2_550, 2_550],
      ['1.1', USD, 110, 110],
      [0.29, USD, 29, 29],
      [1.005, USD, 101, 100],
      ['19.990001', USD, 2_000, 1_999],
      ['0.0001', USD, 1, 0],
      ['19.990000', USD, 1_999, 1_999],
      [0, USD, 0, 0],
      ['0.00', USD, 0, 0],
      ['-0', USD, 0, 0],
      ['007.5', USD, 750, 750],
      ['.5', USD, 50, 50],
      ['5.', USD, 500, 500],
      ['+5', USD, 500, 500],
      [1e-7, USD, 1, 0],
      ['1.5e3', USD, 150_000, 150_000],
      ['1234.5E-2', USD, 1_235, 1_234],
      ['1e-999999999999', USD, 1, 0],
      ['0e999999999999', USD, 0, 0],
      ['-1.239', USD, -123, -124],
      ['-0.001', USD, 0, -1],
      ['12.4', JPY, 13, 12],
      ['1.234', KWD, 1_234, 1_234],
      ['1.23', money('BHD', 3), 1_230, 1_230],
      ['90071992547409.91', USD, 9_007_199_254_740_991, 9_007_199_254_740_991],
    ])('reads %j of %o', (value, ctx, up, down) => {
      // Object.is tells -0 from 0.
      expect(Object.is(fromAmount(value, ctx, 'up'), up)).toBe(true);
      expect(Object.is(fromAmount(value, ctx, 'down'), down)).toBe(true);
    });

    it.each([
      undefined,
      null,
      '',
      ' ',
      ' 5',
      '5\n',
      '-',
      '.',
      'e5',
      '1,50',
      '1 000',
      '1.2.3',
      '$5',
      '0x10',
      'NaN',
      'Infinity',
      Number.NaN,
      Number.POSITIVE_INFINITY,
      true,
      [5],
      { amount: 5 },
      '90071992547409.92',
      '1e30',
      '1e999999999999',
      '9'.repeat(1_000_000),
    ])('answers null, not 0, for an amount it cannot read (%#)', (value) => {
      expect(fromAmount(value, USD, 'up')).toBeNull();
      expect(fromAmount(value, USD, 'down')).toBeNull();
    });
  });
}
