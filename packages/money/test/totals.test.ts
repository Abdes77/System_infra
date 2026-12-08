// `convertEntries` for `sum` and `avg` (design part 14, D9 and 4.1; spec Q14.6). Amounts are in
// minor units; a rate is from the entry's currency to the target. Each expected amount is worked
// out by hand in the comment beside the case: `amount × rate × 10^(digits to − digits from)`.
import { describe, expect, it } from 'vitest';
import { convertEntries, type MoneyEntry, type Rate } from '../src/index.ts';

/** A rate function over a table that counts the questions put to it. */
function stub(table: Record<string, Rate>) {
  const asked: string[] = [];
  const rateOf = (currency: string): Rate | null => {
    asked.push(currency);
    return table[currency] ?? null;
  };
  return { asked, rateOf };
}

const e = (currency: string, amount: number, count?: number, sum?: number): MoneyEntry => {
  const entry: MoneyEntry = { currency, amount };
  if (count !== undefined) entry.count = count;
  if (sum !== undefined) entry.sum = sum;
  return entry;
};

describe('convertEntries sum', () => {
  it('converts one currency', () => {
    // EUR 5.00 at 1.1 = USD 5.50 = 550
    const r = convertEntries('sum', [e('EUR', 500)], 'USD', stub({ EUR: '1.1' }).rateOf);
    expect(r).toEqual({ entries: [e('USD', 550)], used: ['EUR'], missing: [] });
  });

  it('converts two currencies', () => {
    // EUR 500 at 1.1 = 550; GBP 200 at 1.25 = 250; 550 + 250 = 800
    const { rateOf } = stub({ EUR: '1.1', GBP: '1.25' });
    const r = convertEntries('sum', [e('GBP', 200), e('EUR', 500)], 'USD', rateOf);
    expect(r).toEqual({ entries: [e('USD', 800)], used: ['EUR', 'GBP'], missing: [] });
  });

  it('converts three currencies of 0, 2 and 3 digits', () => {
    // EUR 500 at 1.1 = 550; JPY 1000 (no decimals) at 0.0067: 1000 × 0.0067 × 10^2 = 670;
    // KWD 2000 (2.000) at 3.25: 2000 × 3.25 × 10^(2−3) = 650; 550 + 670 + 650 = 1870
    const { rateOf } = stub({ EUR: '1.1', JPY: '0.0067', KWD: '3.25' });
    const r = convertEntries('sum', [e('KWD', 2000), e('JPY', 1000), e('EUR', 500)], 'USD', rateOf);
    expect(r).toEqual({ entries: [e('USD', 1870)], used: ['EUR', 'JPY', 'KWD'], missing: [] });
  });

  it('converts five currencies', () => {
    // 550 (EUR) + 670 (JPY) + 650 (KWD) as above; GBP 200 at 1.25 = 250; CHF 100 at 1.1 = 110;
    // 550 + 670 + 650 + 250 + 110 = 2230
    const { rateOf } = stub({ EUR: '1.1', JPY: '0.0067', KWD: '3.25', GBP: '1.25', CHF: '1.1' });
    const list = [e('EUR', 500), e('JPY', 1000), e('KWD', 2000), e('GBP', 200), e('CHF', 100)];
    const r = convertEntries('sum', list, 'USD', rateOf);
    expect(r).toEqual({
      entries: [e('USD', 2230)],
      used: ['CHF', 'EUR', 'GBP', 'JPY', 'KWD'],
      missing: [],
    });
  });

  it('keeps one currency without a rate after the converted entry', () => {
    // EUR 500 at 1.1 = 550; SEK 300 has no rate and stays
    const r = convertEntries(
      'sum',
      [e('SEK', 300), e('EUR', 500)],
      'USD',
      stub({ EUR: '1.1' }).rateOf,
    );
    expect(r).toEqual({ entries: [e('USD', 550), e('SEK', 300)], used: ['EUR'], missing: ['SEK'] });
  });

  it('keeps two currencies without a rate, by code', () => {
    // EUR 500 at 1.1 = 550; SEK 300 and NOK 100 stay, NOK first
    const list = [e('SEK', 300), e('EUR', 500), e('NOK', 100)];
    const r = convertEntries('sum', list, 'USD', stub({ EUR: '1.1' }).rateOf);
    expect(r).toEqual({
      entries: [e('USD', 550), e('NOK', 100), e('SEK', 300)],
      used: ['EUR'],
      missing: ['NOK', 'SEK'],
    });
  });

  it('adds the target entry as it is', () => {
    // USD 1000 + EUR 500 at 1.1 (550) = 1550; SEK 300 stays
    const list = [e('SEK', 300), e('EUR', 500), e('USD', 1000)];
    const r = convertEntries('sum', list, 'USD', stub({ EUR: '1.1' }).rateOf);
    expect(r).toEqual({
      entries: [e('USD', 1550), e('SEK', 300)],
      used: ['EUR'],
      missing: ['SEK'],
    });
  });

  it('returns the target entry alone', () => {
    const r = convertEntries('sum', [e('USD', 1000)], 'USD', stub({}).rateOf);
    expect(r).toEqual({ entries: [e('USD', 1000)], used: [], missing: [] });
  });

  it('returns the target entry with the others unconverted when none has a rate', () => {
    const r = convertEntries('sum', [e('SEK', 300), e('USD', 1000)], 'USD', stub({}).rateOf);
    expect(r).toEqual({ entries: [e('USD', 1000), e('SEK', 300)], used: [], missing: ['SEK'] });
  });

  it('adds no converted entry when none has a rate and none is in the target', () => {
    const r = convertEntries('sum', [e('SEK', 300), e('NOK', 100)], 'USD', stub({}).rateOf);
    expect(r).toEqual({
      entries: [e('NOK', 100), e('SEK', 300)],
      used: [],
      missing: ['NOK', 'SEK'],
    });
  });

  it('gives nothing for no entries', () => {
    const r = convertEntries('sum', [], 'USD', stub({ EUR: '1.1' }).rateOf);
    expect(r).toEqual({ entries: [], used: [], missing: [] });
  });

  it('never asks the rate of the target and asks once per other currency', () => {
    const { asked, rateOf } = stub({ EUR: '1.1', GBP: '1.25' });
    convertEntries('sum', [e('GBP', 1), e('USD', 5), e('EUR', 2), e('SEK', 3)], 'USD', rateOf);
    expect(asked.sort()).toEqual(['EUR', 'GBP', 'SEK']);
  });

  it('rounds each currency half away from zero before adding', () => {
    // EUR 1 at 1.5 = 1.5 -> 2; GBP 1 at 1.5 -> 2; total 4 (not 3, the rounding of 3.0 is 3)
    const { rateOf } = stub({ EUR: '1.5', GBP: '1.5' });
    expect(convertEntries('sum', [e('EUR', 1), e('GBP', 1)], 'USD', rateOf).entries).toEqual([
      e('USD', 4),
    ]);
    // EUR -1 at 1.5 = -1.5 -> -2
    expect(convertEntries('sum', [e('EUR', -1)], 'USD', rateOf).entries).toEqual([e('USD', -2)]);
  });

  it('converts into a currency of 0 digits and one of 3 digits', () => {
    // target JPY: EUR 1000 (10.00) at 150: 1000 × 150 × 10^(0−2) = 1500
    expect(
      convertEntries('sum', [e('EUR', 1000)], 'JPY', stub({ EUR: '150' }).rateOf).entries,
    ).toEqual([e('JPY', 1500)]);
    // target KWD: USD 1000 at 0.3: 1000 × 0.3 × 10^(3−2) = 3000
    expect(
      convertEntries('sum', [e('USD', 1000)], 'KWD', stub({ USD: '0.3' }).rateOf).entries,
    ).toEqual([e('KWD', 3000)]);
  });

  it('keeps the fields of an entry without a rate and does not change the input', () => {
    const list = [e('SEK', 300, 2, 600), e('EUR', 500, 1, 500)];
    const copy = structuredClone(list);
    const r = convertEntries('sum', list, 'USD', stub({ EUR: '1.1' }).rateOf);
    expect(r.entries).toEqual([
      { currency: 'USD', amount: 550 },
      { currency: 'SEK', amount: 300, count: 2, sum: 600 },
    ]);
    expect(list).toEqual(copy);
  });

  it('throws RangeError when the sum is not a safe integer', () => {
    const big = Number.MAX_SAFE_INTEGER;
    const { rateOf } = stub({ EUR: '1' });
    expect(() => convertEntries('sum', [e('USD', big), e('EUR', 100)], 'USD', rateOf)).toThrow(
      RangeError,
    );
  });

  it('throws RangeError when an amount is not a safe integer', () => {
    expect(() => convertEntries('sum', [e('USD', 1.5)], 'USD', () => null)).toThrow(RangeError);
    expect(() => convertEntries('sum', [e('EUR', 1.5)], 'USD', () => '1')).toThrow(RangeError);
  });
});

describe('convertEntries avg', () => {
  it('converts one currency', () => {
    // EUR sum 101 at 1.1 = 111.1 -> 111; count 2; 111 ÷ 2 = 55.5 -> 56
    const r = convertEntries('avg', [e('EUR', 51, 2, 101)], 'USD', stub({ EUR: '1.1' }).rateOf);
    expect(r).toEqual({ entries: [e('USD', 56)], used: ['EUR'], missing: [] });
  });

  it('converts two currencies', () => {
    // EUR sum 100 at 1.1 = 110 (count 2); GBP sum 300 at 1.25 = 375 (count 3);
    // (110 + 375) ÷ (2 + 3) = 485 ÷ 5 = 97
    const { rateOf } = stub({ EUR: '1.1', GBP: '1.25' });
    const list = [e('GBP', 100, 3, 300), e('EUR', 50, 2, 100)];
    expect(convertEntries('avg', list, 'USD', rateOf)).toEqual({
      entries: [e('USD', 97)],
      used: ['EUR', 'GBP'],
      missing: [],
    });
  });

  it('converts three currencies of 0, 2 and 3 digits', () => {
    // JPY sum 4000 at 0.0067: 4000 × 0.0067 × 10^2 = 2680 (count 4); KWD sum 2000 at 3.25: 650
    // (count 1); EUR sum 500 at 1.1 = 550 (count 5); (2680 + 650 + 550) ÷ 10 = 3880 ÷ 10 = 388
    const { rateOf } = stub({ EUR: '1.1', JPY: '0.0067', KWD: '3.25' });
    const list = [e('JPY', 1000, 4, 4000), e('KWD', 2000, 1, 2000), e('EUR', 100, 5, 500)];
    expect(convertEntries('avg', list, 'USD', rateOf).entries).toEqual([e('USD', 388)]);
  });

  it('converts five currencies', () => {
    // 2680 (JPY, 4) + 650 (KWD, 1) + 550 (EUR, 5) + GBP sum 200 at 1.25 = 250 (2) + CHF sum 300
    // at 1.1 = 330 (3); 4460 ÷ 15 = 297.33 -> 297
    const { rateOf } = stub({ EUR: '1.1', JPY: '0.0067', KWD: '3.25', GBP: '1.25', CHF: '1.1' });
    const list = [
      e('JPY', 1000, 4, 4000),
      e('KWD', 2000, 1, 2000),
      e('EUR', 100, 5, 500),
      e('GBP', 100, 2, 200),
      e('CHF', 100, 3, 300),
    ];
    expect(convertEntries('avg', list, 'USD', rateOf)).toEqual({
      entries: [e('USD', 297)],
      used: ['CHF', 'EUR', 'GBP', 'JPY', 'KWD'],
      missing: [],
    });
  });

  it('keeps one currency without a rate, unchanged and without count', () => {
    // EUR (count 1, sum 50) at 1.1 = 55; 55 ÷ 1 = 55; SEK stays
    const list = [e('SEK', 7), e('EUR', 50, 1, 50)];
    const r = convertEntries('avg', list, 'USD', stub({ EUR: '1.1' }).rateOf);
    expect(r).toEqual({ entries: [e('USD', 55), e('SEK', 7)], used: ['EUR'], missing: ['SEK'] });
  });

  it('keeps two currencies without a rate, by code', () => {
    // as above; NOK 3 and SEK 7 stay, NOK first
    const list = [e('SEK', 7), e('EUR', 50, 1, 50), e('NOK', 3)];
    const r = convertEntries('avg', list, 'USD', stub({ EUR: '1.1' }).rateOf);
    expect(r.entries).toEqual([e('USD', 55), e('NOK', 3), e('SEK', 7)]);
    expect(r.missing).toEqual(['NOK', 'SEK']);
  });

  it('adds the target entry sum as it is', () => {
    // USD (count 2, sum 200) + EUR (count 1, sum 50) at 1.1 = 55; (200 + 55) ÷ 3 = 85; SEK 7 stays
    const list = [e('SEK', 7), e('EUR', 50, 1, 50), e('USD', 100, 2, 200)];
    const r = convertEntries('avg', list, 'USD', stub({ EUR: '1.1' }).rateOf);
    expect(r).toEqual({ entries: [e('USD', 85), e('SEK', 7)], used: ['EUR'], missing: ['SEK'] });
  });

  it('uses the sum of the target entry, not its amount', () => {
    // sum 100 ÷ count 3 = 33.33 -> 33, whatever the amount says
    const r = convertEntries('avg', [e('USD', 999, 3, 100)], 'USD', stub({}).rateOf);
    expect(r).toEqual({ entries: [e('USD', 33)], used: [], missing: [] });
  });

  it('rounds half away from zero', () => {
    // 5 ÷ 2 = 2.5 -> 3; -5 ÷ 2 = -2.5 -> -3
    expect(convertEntries('avg', [e('USD', 0, 2, 5)], 'USD', () => null).entries).toEqual([
      e('USD', 3),
    ]);
    expect(convertEntries('avg', [e('USD', 0, 2, -5)], 'USD', () => null).entries).toEqual([
      e('USD', -3),
    ]);
  });

  it('converts into a currency of 3 digits', () => {
    // target KWD: USD sum 1000 at 0.3: 1000 × 0.3 × 10 = 3000 (count 2); KWD sum 500 (count 2);
    // 3500 ÷ 4 = 875
    const list = [e('USD', 500, 2, 1000), e('KWD', 250, 2, 500)];
    expect(convertEntries('avg', list, 'KWD', stub({ USD: '0.3' }).rateOf).entries).toEqual([
      e('KWD', 875),
    ]);
  });

  it('gives amount 0 when the counts add up to 0', () => {
    const list = [e('USD', 0, 0, 0), e('EUR', 0, 0, 0)];
    expect(convertEntries('avg', list, 'USD', stub({ EUR: '1.1' }).rateOf).entries).toEqual([
      e('USD', 0),
    ]);
  });

  it('returns the entries unchanged, by code, when none has a rate and none is in the target', () => {
    const r = convertEntries('avg', [e('SEK', 7), e('NOK', 3)], 'USD', stub({}).rateOf);
    expect(r).toEqual({ entries: [e('NOK', 3), e('SEK', 7)], used: [], missing: ['NOK', 'SEK'] });
  });

  it('gives nothing for no entries', () => {
    expect(convertEntries('avg', [], 'USD', stub({}).rateOf)).toEqual({
      entries: [],
      used: [],
      missing: [],
    });
  });

  it('never asks the rate of the target and asks once per other currency', () => {
    const { asked, rateOf } = stub({ EUR: '1.1' });
    convertEntries(
      'avg',
      [e('USD', 1, 1, 1), e('EUR', 1, 1, 1), e('SEK', 3), e('NOK', 4)],
      'USD',
      rateOf,
    );
    expect(asked.sort()).toEqual(['EUR', 'NOK', 'SEK']);
  });

  it('throws TypeError for the target entry alone without count', () => {
    expect(() => convertEntries('avg', [e('USD', 100)], 'USD', () => null)).toThrow(TypeError);
  });

  it('throws TypeError for the target entry without sum', () => {
    const entry: MoneyEntry = { currency: 'USD', amount: 100, count: 2 };
    expect(() => convertEntries('avg', [entry], 'USD', () => null)).toThrow(TypeError);
  });

  it('throws TypeError for an entry with a rate that has no count or no sum', () => {
    const { rateOf } = stub({ EUR: '1.1' });
    expect(() => convertEntries('avg', [e('USD', 1, 1, 1), e('EUR', 50)], 'USD', rateOf)).toThrow(
      TypeError,
    );
    const noSum: MoneyEntry = { currency: 'EUR', amount: 50, count: 1 };
    expect(() => convertEntries('avg', [noSum], 'USD', rateOf)).toThrow(TypeError);
  });

  it('does not need count for an entry without a rate', () => {
    expect(() => convertEntries('avg', [e('SEK', 7)], 'USD', () => null)).not.toThrow();
  });

  it('throws RangeError when the sum is not a safe integer', () => {
    const big = Number.MAX_SAFE_INTEGER;
    const list = [e('USD', 1, 1, big), e('EUR', 1, 1, 100)];
    expect(() => convertEntries('avg', list, 'USD', stub({ EUR: '1' }).rateOf)).toThrow(RangeError);
  });
});
