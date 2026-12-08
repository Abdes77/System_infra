// The value layer (docs/FORMULAS.md "Values and text forms", "Arithmetic", "Division and
// rounding", "Overflow", "Money"): exact decimals, money, durations, conversions and text forms.
// Runs in the browser project (happy-dom): the same code gives the same digits on the server.
import { describe, expect, it } from 'vitest';
import type { Decimal } from '../src/types.ts';
import {
  decFromInt,
  fromJsNumber,
  parseNumberText,
  toJsNumber,
  toStoredNumber,
  toWholeNumber,
} from '../src/values/convert.ts';
import {
  abs,
  add,
  checkRange,
  cmp,
  dec,
  div,
  isInteger,
  isValueError,
  isZero,
  mul,
  neg,
  plain,
  pow,
  round,
  sub,
  truncQuotient,
  type ValueError,
} from '../src/values/decimal.ts';
import {
  addDuration,
  divDuration,
  fromDays,
  fromHours,
  fromMinutes,
  mulDuration,
  negDuration,
  subDuration,
  toHours,
  toMinutes,
} from '../src/values/duration.ts';
import {
  addMoney,
  cmpMoney,
  divMoney,
  divMoneyByMoney,
  eqMoney,
  fromMinor,
  type Money,
  mulMoney,
  negMoney,
  roundMoney,
  subMoney,
  toMinor,
} from '../src/values/money.ts';
import { charCount, checkTextSize, durationText, toText } from '../src/values/text.ts';

/** The value of a result that must not be an error. */
function ok<T>(v: T | ValueError): T {
  if (isValueError(v)) throw new Error(`unexpected ${v.error}`);
  return v;
}

const p = (v: Decimal | ValueError) => plain(ok(v));
const eur = (amount: string): Money => ({ amount: dec(amount), currency: 'EUR' });
const digits = (code: string) => ({ EUR: 2, USD: 2, JPY: 0, KWD: 3 })[code] ?? 2;

describe('exact decimals', () => {
  it('adds 0.1 and 0.2 to exactly 0.3', () => {
    const r = add(dec('0.1'), dec('0.2'));
    expect(plain(r)).toBe('0.3');
    expect(cmp(r, dec('0.3'))).toBe(0);
  });

  it('subtracts and multiplies exactly, never rounding a product', () => {
    expect(plain(sub(dec('1.5'), dec('2.25')))).toBe('-0.75');
    expect(plain(mul(dec('0.000000000000000000005'), dec('1')))).toBe('0.000000000000000000005');
    expect(plain(mul(dec('10.25'), dec('1.5')))).toBe('15.375');
  });

  it('divides to 20 places, half away from zero', () => {
    expect(p(div(dec('1'), dec('3')))).toBe('0.33333333333333333333');
    expect(p(div(dec('1'), dec('3'))).split('.')[1]).toHaveLength(20);
    expect(p(div(dec('2'), dec('3')))).toBe('0.66666666666666666667');
    expect(p(div(dec('-2'), dec('3')))).toBe('-0.66666666666666666667');
    expect(p(div(dec('10'), dec('4')))).toBe('2.5');
  });

  it('gives div_zero for a zero divisor', () => {
    expect(div(dec('1'), dec('0'))).toEqual({ error: 'div_zero' });
    expect(div(dec('0'), dec('-0'))).toEqual({ error: 'div_zero' });
  });

  it('rounds half away from zero, up away from zero and down toward zero', () => {
    expect(plain(round(dec('2.5'), 0, 'half'))).toBe('3');
    expect(plain(round(dec('-2.5'), 0, 'half'))).toBe('-3');
    expect(plain(round(dec('2.4'), 0, 'half'))).toBe('2');
    expect(plain(round(dec('2.1'), 0, 'up'))).toBe('3');
    expect(plain(round(dec('-2.1'), 0, 'up'))).toBe('-3');
    expect(plain(round(dec('2.9'), 0, 'down'))).toBe('2');
    expect(plain(round(dec('-2.9'), 0, 'down'))).toBe('-2');
    expect(plain(round(dec('1.005'), 2))).toBe('1.01');
    expect(plain(round(dec('1250'), -2))).toBe('1300');
    expect(plain(round(dec('-1250'), -2, 'down'))).toBe('-1200');
    expect(plain(round(dec('-0.4'), 0))).toBe('0');
  });

  it('negates, takes absolute values, compares and tests', () => {
    expect(plain(neg(dec('1.5')))).toBe('-1.5');
    expect(plain(neg(dec('0')))).toBe('0');
    expect(plain(abs(dec('-1.5')))).toBe('1.5');
    expect(cmp(dec('1.0'), dec('1'))).toBe(0);
    expect(cmp(dec('-1'), dec('1'))).toBe(-1);
    expect(isZero(dec('-0'))).toBe(true);
    expect(isInteger(dec('3.000'))).toBe(true);
    expect(isInteger(dec('3.5'))).toBe(false);
    expect(plain(truncQuotient(dec('-129600000'), dec('86400000')))).toBe('-1');
  });

  it('is overflow at 10^30 and not below', () => {
    expect(checkRange(dec('1e30'))).toEqual({ error: 'overflow' });
    expect(checkRange(dec('-1e30'))).toEqual({ error: 'overflow' });
    expect(p(checkRange(dec('999999999999999999999999999999.99')))).toBe(
      '999999999999999999999999999999.99',
    );
    const big = mul(dec('1000000000000000'), dec('1000000000000000'));
    expect(checkRange(big)).toEqual({ error: 'overflow' });
  });

  it('raises to whole powers and stops at the first overflow inside pow', () => {
    expect(p(pow(dec('2'), 10))).toBe('1024');
    expect(p(pow(dec('0'), 0))).toBe('1');
    expect(p(pow(dec('-1.5'), 3))).toBe('-3.375');
    expect(p(pow(dec('10'), 29))).toBe(`1${'0'.repeat(29)}`);
    expect(pow(dec('10'), 30)).toEqual({ error: 'overflow' });
    // 10^100 would be far beyond; the loop stops at the 30th factor.
    expect(pow(dec('10'), 100)).toEqual({ error: 'overflow' });
    // A value that would come back into range (0.1^n after 10^n) never gets there.
    expect(pow(dec('-10'), 31)).toEqual({ error: 'overflow' });
  });

  it('writes plain text without exponent or trailing zeros, -0 as 0', () => {
    expect(plain(dec('1.50'))).toBe('1.5');
    expect(plain(dec('1e-7'))).toBe('0.0000001');
    expect(plain(dec('1e25'))).toBe('10000000000000000000000000');
    expect(plain(dec('-0'))).toBe('0');
    expect(plain(dec('100'))).toBe('100');
    expect(plain(mul(dec('-1'), dec('0')))).toBe('0');
  });
});

describe('conversions', () => {
  it('reads JavaScript numbers by their shortest round-trip text', () => {
    expect(p(fromJsNumber(0.1))).toBe('0.1');
    expect(p(fromJsNumber(1e21))).toBe('1000000000000000000000');
    expect(p(fromJsNumber(-0))).toBe('0');
    expect(fromJsNumber(Number.NaN)).toEqual({ error: 'bad_number' });
    expect(fromJsNumber(Number.POSITIVE_INFINITY)).toEqual({ error: 'bad_number' });
  });

  it('writes JavaScript numbers and stored numbers of 15 significant digits', () => {
    expect(toJsNumber(dec('12.5'))).toBe(12.5);
    expect(toStoredNumber(dec('0.66666666666666666667'))).toBe(0.666666666666667);
    expect(toStoredNumber(dec('1234567890.123456789'))).toBe(1234567890.12346);
    expect(Object.is(toStoredNumber(dec('-0')), 0)).toBe(true);
  });

  it('parses number text after trimming, else bad_number', () => {
    expect(p(parseNumberText(' 12.50 '))).toBe('12.5');
    expect(p(parseNumberText('-3'))).toBe('-3');
    for (const bad of ['', '1e5', '.5', '5.', '+1', '1,5', 'abc', '0x10']) {
      expect(parseNumberText(bad)).toEqual({ error: 'bad_number' });
    }
  });

  it('gives whole numbers in a range, else bad_number', () => {
    expect(toWholeNumber(dec('12'), 0, 100)).toBe(12);
    expect(toWholeNumber(dec('1.5'), 0, 100)).toEqual({ error: 'bad_number' });
    expect(toWholeNumber(dec('101'), 0, 100)).toEqual({ error: 'bad_number' });
    expect(plain(decFromInt(-42))).toBe('-42');
  });
});

describe('money', () => {
  it('adds, subtracts and divides in one currency', () => {
    expect(ok(addMoney(eur('10.25'), eur('0.75')))).toEqual(eur('11'));
    expect(plain(ok(subMoney(eur('10'), eur('0.01'))).amount)).toBe('9.99');
    expect(plain(ok(divMoney(eur('10'), dec('3'))).amount)).toBe('3.33333333333333333333');
    expect(p(divMoneyByMoney(eur('10'), eur('4')))).toBe('2.5');
    expect(plain(ok(mulMoney(eur('10.25'), dec('1.5'))).amount)).toBe('15.375');
    expect(plain(negMoney(eur('5')).amount)).toBe('-5');
  });

  it('is currency_mix for two currencies in +, - and money / money', () => {
    const usd: Money = { amount: dec('1'), currency: 'USD' };
    expect(addMoney(eur('1'), usd)).toEqual({ error: 'currency_mix' });
    expect(subMoney(eur('1'), usd)).toEqual({ error: 'currency_mix' });
    expect(divMoneyByMoney(eur('1'), usd)).toEqual({ error: 'currency_mix' });
    expect(cmpMoney(eur('1'), usd)).toBeUndefined();
    expect(eqMoney(eur('1'), usd)).toBe(false);
    expect(eqMoney(eur('1.0'), eur('1'))).toBe(true);
  });

  it('is div_zero and overflow where the numbers are', () => {
    expect(divMoney(eur('1'), dec('0'))).toEqual({ error: 'div_zero' });
    expect(divMoneyByMoney(eur('1'), eur('0'))).toEqual({ error: 'div_zero' });
    expect(mulMoney(eur('1e29'), dec('10'))).toEqual({ error: 'overflow' });
  });

  it('rounds money and converts to and from minor units', () => {
    expect(plain(roundMoney(eur('15.375'), 2).amount)).toBe('15.38');
    expect(plain(roundMoney(eur('15.375'), 2, 'down').amount)).toBe('15.37');
    expect(toMinor(eur('10.50'), 2)).toBe(1050);
    expect(toMinor(eur('-0.01'), 2)).toBe(-1);
    expect(toMinor(eur('15.375'), 2)).toBeUndefined();
    expect(toMinor({ amount: dec('1500'), currency: 'JPY' }, 0)).toBe(1500);
    expect(toMinor({ amount: dec('1500.5'), currency: 'JPY' }, 0)).toBeUndefined();
    expect(toMinor({ amount: dec('1.250'), currency: 'KWD' }, 3)).toBe(1250);
    expect(plain(fromMinor(1050, 'EUR', 2).amount)).toBe('10.5');
    expect(plain(fromMinor(1500, 'JPY', 0).amount)).toBe('1500');
    expect(plain(fromMinor(-1, 'KWD', 3).amount)).toBe('-0.001');
  });
});

describe('durations', () => {
  const h36 = { ms: dec('129600000') };

  it('follows the duration rules of the arithmetic table', () => {
    expect(plain(ok(fromDays(dec('2'))).ms)).toBe('172800000');
    expect(plain(ok(fromHours(dec('1.5'))).ms)).toBe('5400000');
    expect(plain(ok(fromMinutes(dec('90'))).ms)).toBe('5400000');
    expect(p(toHours(h36))).toBe('36');
    expect(p(toMinutes(h36))).toBe('2160');
    expect(plain(ok(mulDuration(h36, dec('1.5'))).ms)).toBe('194400000');
    expect(plain(ok(divDuration(h36, dec('7'))).ms)).toBe('18514285.71428571428571428571');
    expect(plain(ok(addDuration(h36, { ms: dec('1296000000') })).ms)).toBe('1425600000');
    expect(plain(ok(subDuration(h36, h36)).ms)).toBe('0');
    expect(plain(negDuration(h36).ms)).toBe('-129600000');
    expect(divDuration(h36, dec('0'))).toEqual({ error: 'div_zero' });
    expect(fromDays(dec('1e25'))).toEqual({ error: 'overflow' });
  });

  it('writes [-]H:MM:SS[.fff] rounded to whole milliseconds', () => {
    expect(durationText(h36)).toBe('36:00:00');
    expect(durationText({ ms: dec('1500') })).toBe('0:00:01.5');
    expect(durationText({ ms: dec('-129600000') })).toBe('-36:00:00');
    expect(durationText({ ms: dec('0') })).toBe('0:00:00');
    expect(durationText({ ms: dec('-0.4') })).toBe('0:00:00');
    expect(durationText({ ms: dec('61001.5') })).toBe('0:01:01.002');
    expect(durationText({ ms: dec('18514285.71428571428571428571') })).toBe('5:08:34.286');
  });
});

describe('text forms', () => {
  it('writes every type as docs/FORMULAS.md states', () => {
    expect(toText(dec('1.50'), 'number', digits)).toBe('1.5');
    expect(toText(eur('1050'), 'money', digits)).toBe('1050.00 EUR');
    expect(toText(eur('15.375'), 'money', digits)).toBe('15.375 EUR');
    expect(toText({ amount: dec('1500'), currency: 'JPY' }, 'money', digits)).toBe('1500 JPY');
    expect(toText({ amount: dec('1.25'), currency: 'KWD' }, 'money', digits)).toBe('1.250 KWD');
    expect(toText({ amount: dec('-0'), currency: 'EUR' }, 'money', 2)).toBe('0.00 EUR');
    expect(toText(true, 'boolean', digits)).toBe('TRUE');
    expect(toText(false, 'boolean', digits)).toBe('FALSE');
    expect(toText('2026-03-15', 'date', digits)).toBe('2026-03-15');
    expect(toText('2026-03-15T09:00:00.000Z', 'dateTime', digits)).toBe('2026-03-15T09:00:00.000Z');
    expect(toText({ ms: dec('129600000') }, 'duration', digits)).toBe('36:00:00');
    expect(toText('abc', 'text', digits)).toBe('abc');
    expect(toText('0190a5e0-0000-7000-8000-00000000aaaa', 'user', digits)).toBe(
      '0190a5e0-0000-7000-8000-00000000aaaa',
    );
    expect(toText(['vip', 'partner'], { list: { choice: 'f' } }, digits)).toBe('vip, partner');
    expect(toText(null, 'number', digits)).toBe('');
  });

  it('fixes the decimals of TEXT with digits, half away from zero', () => {
    expect(toText(dec('1.005'), 'number', digits, 2)).toBe('1.01');
    expect(toText(dec('-2.5'), 'number', digits, 0)).toBe('-3');
    expect(toText(dec('-0.001'), 'number', digits, 2)).toBe('0.00');
    expect(toText(eur('10.25'), 'money', digits, 1)).toBe('10.3 EUR');
    expect(toText({ amount: dec('1.5'), currency: 'KWD' }, 'money', digits)).toBe('1.500 KWD');
  });

  it('is limit_size beyond textResultMax, checked before building', () => {
    expect(checkTextSize(10000)).toBeUndefined();
    expect(checkTextSize(10001)).toEqual({ error: 'limit_size' });
    expect(toText('x'.repeat(10001), 'text', digits)).toEqual({ error: 'limit_size' });
    expect(toText(dec(`1e-9999`), 'number', digits)).toEqual({ error: 'limit_size' });
    expect(toText(dec(`1e-9998`), 'number', digits)).toHaveLength(10000);
    expect(toText(dec('1'), 'number', digits, 20)).toBe('1.00000000000000000000');
    expect(toText(eur('1e-9994'), 'money', digits)).toHaveLength(10000);
    expect(toText(eur('1e-9995'), 'money', digits)).toEqual({ error: 'limit_size' });
    const list = Array.from({ length: 200 }, () => 'y'.repeat(60));
    expect(toText(list, { list: { choice: 'f' } }, digits)).toEqual({ error: 'limit_size' });
  });

  it('counts characters in Unicode code points, not UTF-16 units', () => {
    expect(charCount('a\u{1F600}b')).toBe(3);
    expect(charCount('\uDC00x\uD800')).toBe(3);
    const emoji = '\u{1F600}'.repeat(10000);
    expect(toText(emoji, 'text', digits)).toBe(emoji);
    expect(toText(`${emoji}x`, 'text', digits)).toEqual({ error: 'limit_size' });
    const list = Array.from({ length: 100 }, () => '\u{1F600}'.repeat(98));
    expect(toText(list, { list: 'text' }, digits)).toHaveLength(2 * 9800 + 2 * 99);
    expect(toText([...list, 'z'], { list: 'text' }, digits)).toEqual({ error: 'limit_size' });
  });
});
