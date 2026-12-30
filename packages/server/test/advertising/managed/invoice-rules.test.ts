// A line of a platform's invoice against what was counted and booked (Q41.1262, TADM contract section 6,
// point 30): the amounts of the brief, each part by itself, and seeded lines with the truth beside them.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { InvoiceInput, InvoiceWhy } from '../../../src/advertising/managed/invoice-rules.ts';
import * as rules from '../../../src/advertising/managed/invoice-rules.ts';
import { managedCase } from './attacks/cases.ts';

const { judgeInvoice } = rules;
const EUR = 'EUR';

interface Over {
  counted?: InvoiceInput['counted'];
  countedMinor?: number;
  invoiced?: number;
  fee?: number | null;
  tax?: number;
  currency?: string;
  /** One number: exactly that fee; two: from, to; null: nothing is known. */
  expected?: number | readonly [number, number] | null;
  ledger?: InvoiceInput['ledger'];
  knownTaxBp?: number | null;
}
/** 100.00 counted, booked and invoiced, no fee named or expected, no tax, unless said otherwise. */
function line(over: Over = {}): InvoiceInput {
  const { countedMinor = 10_000, expected = 0 } = over;
  const [lowMinor, highMinor] =
    expected === null || typeof expected === 'number' ? [expected ?? 0, expected ?? 0] : expected;
  return {
    counted:
      over.counted === undefined
        ? { minor: countedMinor, currency: EUR, complete: true }
        : over.counted,
    line: {
      invoicedMinor: over.invoiced ?? 10_000,
      surchargeMinor: over.fee ?? null,
      taxMinor: over.tax ?? 0,
      currency: over.currency ?? EUR,
    },
    expected: expected === null ? null : { lowMinor, highMinor },
    ledger: over.ledger === undefined ? { minor: countedMinor, currency: EUR } : over.ledger,
    knownTaxBp: over.knownTaxBp ?? null,
  };
}
const judge = (over: Over = {}) => judgeInvoice(line(over));
const why = (over: Over = {}) => judge(over).why;

/** What is judged, the reasons, what is unexplained, the media. */
type Row = [string, Over, InvoiceWhy[], number | null, number | null];
const rows: Row[] = [
  ['what we counted', {}, [], 0, 10_000],
  ['a named fee that was expected', { invoiced: 10_500, fee: 500, expected: 500 }, [], 0, 10_000],
  ['no name for the fee expected', { invoiced: 10_500, expected: 500 }, [], 0, 10_000],
  ['5.00 more, nothing expected', { invoiced: 10_500 }, ['more'], 500, 10_500],
  // 1 % of the media that is left, 99.00, and not of the 100.00 counted: the smaller of the two.
  ['0.99 less than with the fee', { invoiced: 10_401, expected: 500 }, [], -99, 9_901],
  ['1.00 less than with the fee', { invoiced: 10_400, expected: 500 }, ['less'], -100, 9_900],
  ['1.01 less than with the fee', { invoiced: 10_399, expected: 500 }, ['less'], -101, 9_899],
  ['3.00 behind the fee', { invoiced: 10_800, expected: 500 }, ['more'], 300, 10_300],
  ['the fee is missing', { expected: 500 }, ['less'], -500, 9_500],
  ['1 % more', { invoiced: 10_100 }, [], 100, 10_100],
  ['1 % and one unit more', { invoiced: 10_101 }, ['more'], 101, 10_101],
  ['1 % of the line less', { invoiced: 9_901 }, [], -99, 9_901],
  ['1 % of what was counted less', { invoiced: 9_900 }, ['less'], -100, 9_900],
  ['1 % and one unit less', { invoiced: 9_899 }, ['less'], -101, 9_899],
  // The fee does not widen the tolerance: 1 % of 100.00, not of 120.00.
  [
    '1.01 more beside a fee of 20.00',
    { invoiced: 12_101, fee: 2_000, expected: 2_000 },
    ['more'],
    101,
    10_101,
  ],
  // From 2.00 to 5.00: the end that is farther away.
  [
    'as much as with the highest fee',
    { invoiced: 10_500, expected: [200, 500] },
    ['surcharge_unsure'],
    300,
    null,
  ],
  [
    'as much as with the lowest fee',
    { invoiced: 10_200, expected: [200, 500] },
    ['surcharge_unsure'],
    -300,
    null,
  ],
  [
    'half way: what we may have paid too much',
    { invoiced: 10_350, expected: [200, 500] },
    ['surcharge_unsure'],
    150,
    null,
  ],
  [
    'more than with any fee',
    { invoiced: 10_800, expected: [200, 500] },
    ['more', 'surcharge_unsure'],
    600,
    null,
  ],
  [
    'less than with any fee',
    { invoiced: 10_000, expected: [200, 500] },
    ['less', 'surcharge_unsure'],
    -500,
    null,
  ],
  ['up to 5.00 open', { invoiced: 10_000, expected: [0, 500] }, ['surcharge_unsure'], -500, null],
  ['a range within 1 %', { invoiced: 10_100, expected: [0, 100] }, [], 100, null],
  // Its lowest end, 99.00 of media, is 1.00 below: more than 1 % of 99.00.
  [
    'a range that ends below 1 %',
    { invoiced: 10_100, expected: [0, 200] },
    ['surcharge_unsure'],
    100,
    null,
  ],
  ['the named fee settles it', { invoiced: 10_500, fee: 500, expected: [200, 500] }, [], 0, 10_000],
  ['the lowest fee, named', { invoiced: 10_200, fee: 200, expected: [200, 500] }, [], 0, 10_000],
  [
    'a unit below the lowest',
    { invoiced: 10_199, fee: 199, expected: [200, 500] },
    ['surcharge_unexpected'],
    0,
    10_000,
  ],
  [
    'a unit above the highest',
    { invoiced: 10_501, fee: 501, expected: [200, 500] },
    ['surcharge_unexpected'],
    0,
    10_000,
  ],
  [
    'a fee where none was expected',
    { invoiced: 10_001, fee: 1 },
    ['surcharge_unexpected'],
    0,
    10_000,
  ],
  ['an expected fee named as 0', { fee: 0, expected: 500 }, ['surcharge_unexpected'], 0, 10_000],
  [
    'a named fee, nothing known',
    { invoiced: 10_500, fee: 500, expected: null },
    ['surcharge_unknown'],
    0,
    10_000,
  ],
  [
    'a named fee and 3.00, nothing known',
    { invoiced: 10_800, fee: 500, expected: null },
    ['more', 'surcharge_unknown'],
    300,
    10_300,
  ],
  ['no name, nothing known', { expected: null }, ['surcharge_unsure'], null, null],
  [
    'more, no name, nothing known',
    { invoiced: 10_800, expected: null },
    ['surcharge_unsure'],
    null,
    null,
  ],
  // No fee makes this good.
  [
    'less, no name, nothing known',
    { invoiced: 9_800, expected: null },
    ['less', 'surcharge_unsure'],
    null,
    null,
  ],
];

describe('media and the fee', () => {
  it.each(rows)('%s', (_what, over, reasons, unexplainedMinor, mediaMinor) => {
    const verdict = judge(over);
    expect(verdict).toMatchObject({
      ok: reasons.length === 0,
      why: reasons,
      unexplainedMinor,
      mediaMinor,
    });
    // A known rate of tax changes nothing but our cost.
    const invoiced = over.invoiced ?? 10_000;
    const tax = Math.round((invoiced * 19) / 100);
    expect(judge({ ...over, tax, knownTaxBp: 1_900 })).toEqual({
      ...verdict,
      ourCostMinor: verdict.ourCostMinor + tax,
    });
    // Media and our cost are the whole line, or the media is not known.
    if (mediaMinor !== null) expect(verdict.ourCostMinor).toBe(invoiced - mediaMinor);
    else expect(verdict.ourCostMinor).toBe(0);
  });

  it('zero invoiced and money counted', () => {
    expect(judge({ invoiced: 0 })).toMatchObject({ why: ['less'], unexplainedMinor: -10_000 });
    // An expected fee cannot be in a line of 0, and is not our cost then.
    expect(judge({ invoiced: 0, expected: 500 })).toEqual({
      ok: false,
      why: ['less'],
      mediaMinor: null,
      unexplainedMinor: -10_500,
      ourCostMinor: 0,
    });
  });

  it('money invoiced and nothing counted', () => {
    const zero = { countedMinor: 0 };
    expect(judge({ ...zero, invoiced: 1 })).toMatchObject({ why: ['more'], unexplainedMinor: 1 });
    // The figures are there and say 0, the invoice too: that fits.
    expect(judge({ ...zero, invoiced: 0 })).toMatchObject({ ok: true, unexplainedMinor: 0 });
    expect(judge({ counted: null })).toMatchObject({
      ok: false,
      why: ['not_counted'],
      mediaMinor: 10_000,
      unexplainedMinor: null,
    });
    expect(why({ counted: null, expected: [0, 500] })).toEqual(['not_counted', 'surcharge_unsure']);
    // The platform took back more than was spent: no tolerance on less than nothing.
    expect(judge({ countedMinor: -5, invoiced: 0 })).toMatchObject({
      why: ['more'],
      unexplainedMinor: 5,
    });
    // Nor on a ledger that is half a unit in a hundred away from it.
    expect(
      why({ countedMinor: -10_000, invoiced: 0, ledger: { minor: -10_050, currency: EUR } }),
    ).toEqual(['more', 'ledger']);
  });

  it('a currency without decimals: whole units, the tolerance rounded down', () => {
    const yen = (counted: number, invoiced: number) =>
      judgeInvoice({
        ...line({ invoiced, currency: 'JPY' }),
        counted: { minor: counted, currency: 'JPY', complete: true },
        ledger: { minor: counted, currency: 'JPY' },
      }).why;
    expect([yen(199, 200), yen(199, 201)]).toEqual([[], ['more']]);
    expect([yen(99, 99), yen(99, 100), yen(99, 98)]).toEqual([[], ['more'], ['less']]);
  });

  it('another currency is never ok, and no difference between two currencies is told', () => {
    const usd = { minor: 10_000, currency: 'USD' };
    for (const over of [
      { currency: 'USD' },
      { counted: { ...usd, complete: true } },
      { ledger: usd },
      { counted: { ...usd, complete: true }, ledger: usd },
      { counted: null, ledger: usd },
    ]) {
      const verdict = judge(over);
      expect(verdict.why).toContain('currency');
      expect(verdict).toMatchObject({ ok: false, unexplainedMinor: null });
    }
    // 200.00 of one currency are not more than 100.00 of another, nor 50.00 less.
    expect(why({ currency: 'USD', invoiced: 20_000 })).toEqual(['currency']);
    expect(why({ ledger: { minor: 5_000, currency: 'USD' } })).toEqual(['currency']);
    // What can still be compared is.
    expect(why({ currency: 'USD', ledger: { minor: 9_000, currency: EUR } })).toEqual([
      'currency',
      'ledger',
    ]);
    expect(why({ invoiced: 10_800, ledger: usd })).toEqual(['currency', 'more']);
  });

  it('figures that are not complete are never ok, and what differs is still told', () => {
    const counted = { minor: 10_000, currency: EUR, complete: false };
    expect(judge({ counted })).toMatchObject({ ok: false, why: ['incomplete'] });
    expect(judge({ counted, invoiced: 10_800 })).toMatchObject({
      why: ['incomplete', 'more'],
      unexplainedMinor: 800,
    });
  });
});

describe('the ledger', () => {
  it('the ledger that differs raises the alarm', () => {
    const booked = (minor: number) => why({ ledger: { minor, currency: EUR } });
    expect(booked(9_000)).toEqual(['ledger']);
    expect(booked(9_900)).toEqual([]);
    expect(booked(9_899)).toEqual(['ledger']);
    expect([booked(10_100), booked(10_101)]).toEqual([[], ['ledger']]);
    expect(judge({ ledger: null })).toMatchObject({ ok: false, why: ['not_booked'] });
    // A fee or tax that was booked to the customer.
    const fee = { invoiced: 10_500, fee: 500, expected: 500 };
    expect(why({ ...fee, ledger: { minor: 10_500, currency: EUR } })).toEqual(['ledger']);
  });

  it('an invoice above the figures and a ledger below them do not add up to 2 %', () => {
    const booked = (invoiced: number, minor: number, over: Over = {}) =>
      why({ invoiced, ledger: { minor, currency: EUR }, ...over });
    // Each is within 1 % of the 100.00 counted; we would pay 101.00 for what was booked as 99.00.
    expect(booked(10_100, 9_900)).toEqual(['ledger']);
    // 1 % of the 101.00 invoiced is 1.01: at it, and one unit above.
    expect([booked(10_100, 9_999), booked(10_100, 9_998)]).toEqual([[], ['ledger']]);
    // The other way: the customer was booked more than the platform asks for.
    expect([booked(9_901, 10_000), booked(9_901, 10_001), booked(9_901, 10_100)]).toEqual([
      [],
      ['ledger'],
      ['ledger'],
    ]);
    // Neither a fee nor tax widens it, and no fee of a range makes it good.
    const named = { fee: 2_000, expected: 2_000, tax: 2_299, knownTaxBp: 1_900 };
    expect([booked(12_100, 9_999, named), booked(12_100, 9_998, named)]).toEqual([[], ['ledger']]);
    // A range: with every fee of it, with some fee of it (the fee has to be named), with none.
    const range = { expected: [50, 100] } as const;
    expect([
      booked(10_150, 9_949, range),
      booked(10_150, 9_998, range),
      booked(10_150, 9_999, range),
    ]).toEqual([['ledger'], ['surcharge_unsure'], []]);
    // 2 % behind a range that fits the figures at both ends: a fee of 1.00 makes it good, none does not.
    const narrow = { expected: [0, 100] } as const;
    expect([
      booked(10_100, 9_900, narrow),
      booked(10_100, 9_900, { ...narrow, fee: 100 }),
      booked(10_100, 9_900, { ...narrow, fee: 0 }),
    ]).toEqual([['surcharge_unsure'], [], ['ledger']]);
    // The other way: booked 1 % more than counted, and the highest fee of the range leaves 1.50 less.
    const lower = { expected: [50, 100] } as const;
    expect([
      booked(10_050, 10_100, lower),
      booked(10_050, 10_100, { ...lower, fee: 50 }),
      booked(10_050, 10_100, { ...lower, fee: 100 }),
    ]).toEqual([['surcharge_unsure'], [], ['ledger']]);
    // A line that differs from the figures says so, and not that the ledger does.
    expect(booked(10_800, 10_000)).toEqual(['more']);
    expect(booked(9_000, 10_000)).toEqual(['less']);
  });
});

describe('tax', () => {
  it('another rate than the accepted one is unusual, by more than 1 % of what is invoiced', () => {
    const taxed = (tax: number, knownTaxBp: number | null = 1_900) => why({ tax, knownTaxBp });
    expect(taxed(1_900)).toEqual([]);
    expect(taxed(4_000)).toEqual(['tax_unusual']);
    expect([taxed(2_000), taxed(2_001)]).toEqual([[], ['tax_unusual']]);
    expect([taxed(1_800), taxed(1_799)]).toEqual([[], ['tax_unusual']]);
    expect(taxed(0)).toEqual(['tax_unusual']);
    expect([taxed(1, null), taxed(0, null), taxed(101, 0)]).toEqual([
      ['tax_unusual'],
      [],
      ['tax_unusual'],
    ]);
    // An accepted rate of 0 is a rate as any other: 1 % of what is invoiced, and no more.
    expect(taxed(100, 0)).toEqual([]);
    expect(why({ countedMinor: 0, invoiced: 0, tax: 1, knownTaxBp: 1_900 })).toEqual([
      'tax_unusual',
    ]);
  });

  it('a tax that was only rounded to a whole unit is no other rate', () => {
    const small = (tax: number) => why({ countedMinor: 3, invoiced: 3, tax, knownTaxBp: 1_900 });
    expect([small(0), small(1), small(2)]).toEqual([[], [], ['tax_unusual']]);
  });
});

describe('what is no amount', () => {
  it.each<[string, Over]>([
    ['a fraction invoiced', { invoiced: 100.5 }],
    ['more than a safe number', { invoiced: 2 ** 53 }],
    ['less than nothing invoiced', { invoiced: -1 }],
    ['a fraction of a fee', { fee: 0.5 }],
    ['a fee below 0', { fee: -1 }],
    ['a fee above the line', { fee: 10_001 }],
    ['tax that is no number', { tax: Number.NaN }],
    ['tax below 0', { tax: -1 }],
    ['a fraction counted', { countedMinor: 0.1 }],
    ['a fraction counted in another currency', { countedMinor: 0.1, currency: 'USD' }],
    [
      'a fraction booked, nothing counted',
      { counted: null, ledger: { minor: 1.5, currency: EUR } },
    ],
    ['a fraction expected beside a named fee', { fee: 1, expected: [0, 1.5] }],
    ['an expected fee below 0', { expected: [-1, 1] }],
    ['the lowest above the highest', { expected: [2, 1] }],
    ['a fraction of a rate', { knownTaxBp: 19.5 }],
    ['a rate below 0', { knownTaxBp: -1 }],
  ])('%s throws', (_what, over) => {
    expect(() => judge(over)).toThrow(RangeError);
  });

  it('the largest amounts are exact, and our cost beyond them throws', () => {
    const most = Number.MAX_SAFE_INTEGER;
    const huge = { countedMinor: most, invoiced: most };
    expect(judge(huge)).toMatchObject({ ok: true, mediaMinor: most });
    expect(why({ ...huge, tax: Math.round(most / 5), knownTaxBp: 2_000 })).toEqual([]);
    expect(() => judge({ ...huge, fee: most, tax: most })).toThrow(RangeError);
  });
});

it('gives no sum of media and our cost, and no other function', () => {
  expect(Object.keys(rules)).toEqual(['judgeInvoice']);
  expect(Object.keys(judge()).sort()).toEqual(
    'mediaMinor ok ourCostMinor unexplainedMinor why'.split(' '),
  );
});

describe('attacks', () => {
  it('M5-19: a fee covers no line that is wrong', () => {
    managedCase('M5-19');
    expect(judge({ invoiced: 10_800, expected: 500 })).toMatchObject({
      ok: false,
      why: ['more'],
      unexplainedMinor: 300,
    });
    expect(judge({ invoiced: 10_800, fee: 800, expected: 500 })).toMatchObject({
      ok: false,
      why: ['surcharge_unexpected'],
      mediaMinor: 10_000,
    });
    const third = { invoiced: 10_300, expected: [0, 500] } as const;
    expect(judge(third)).toMatchObject({
      ok: false,
      why: ['surcharge_unsure'],
      unexplainedMinor: 300,
    });
    const fees = Array.from({ length: 501 }, (_, fee) => fee);
    const fits = fees.filter((fee) => judge({ ...third, fee }).ok);
    // 3.00, give or take 1 %: of the 100.00 counted where the media is more, of the media where it is less.
    expect([fits[0], fits.at(-1)]).toEqual([200, 399]);
    expect(judge({ ...third, fee: 300 })).toMatchObject({ ok: true, unexplainedMinor: 0 });
  });

  it('M5-20: tax typed as media, and media typed as tax', () => {
    managedCase('M5-20');
    expect(judge({ invoiced: 11_900, knownTaxBp: 1_900 })).toEqual({
      ok: false,
      why: ['more', 'tax_unusual'],
      mediaMinor: 11_900,
      unexplainedMinor: 1_900,
      ourCostMinor: 0,
    });
    expect(judge({ tax: 3_900, knownTaxBp: 1_900 })).toEqual({
      ok: false,
      why: ['tax_unusual'],
      mediaMinor: 10_000,
      unexplainedMinor: 0,
      ourCostMinor: 3_900,
    });
  });
});

describe('seeded lines', () => {
  /** A true month: what was spent, a fee within what is expected, tax at the rate that was accepted. */
  const month = fc
    .record({
      media: fc.oneof(
        fc.integer({ min: 0, max: 300 }),
        fc.integer({ min: 0, max: 10_000_000 }),
        fc.integer({ min: 0, max: 10 ** 12 }),
      ),
      feeBp: fc.constantFrom(0, 200, 225, 500, 2_000),
      below: fc.nat(1_000),
      above: fc.nat(1_000),
      knows: fc.constantFrom('named' as const, 'exact' as const),
      taxBp: fc.integer({ min: 0, max: 2_500 }),
      /** How far, in units above the tolerance, and which way. */
      by: fc.oneof(fc.integer({ min: 1, max: 5 }), fc.integer({ min: 1, max: 10 ** 9 })),
      up: fc.boolean(),
      wide: fc.boolean(),
    })
    .map((m) => ({ ...m, fee: Math.round((m.media * m.feeBp) / 10_000) }));
  type Month = typeof month extends fc.Arbitrary<infer M> ? M : never;
  const taxOf = (invoiced: number, bp: number) => Math.round((invoiced * bp) / 10_000);

  const input = (m: Month, media = m.media, range = m.knows === 'named'): InvoiceInput => {
    const invoiced = media + m.fee;
    return {
      counted: { minor: m.media, currency: EUR, complete: true },
      line: {
        invoicedMinor: invoiced,
        surchargeMinor: m.knows === 'named' ? m.fee : null,
        taxMinor: taxOf(invoiced, m.taxBp),
        currency: EUR,
      },
      expected: {
        lowMinor: range ? Math.max(0, m.fee - m.below) : m.fee,
        highMinor: range ? m.fee + m.above : m.fee,
      },
      ledger: { minor: m.media, currency: EUR },
      knownTaxBp: m.taxBp,
    };
  };
  /** A difference above 1 % of the media, with its sign; one below 0 only as far as there is media. */
  const planted = (m: Month): number => {
    const size = Math.floor(m.media / 100) + m.by;
    return m.up || size > m.media ? size : -size;
  };

  it('a difference never hides behind an expected fee', async () => {
    let lines = 0;
    await fc.assert(
      fc.property(month, (m) => {
        lines += 1;
        const clean = judgeInvoice(input(m));
        expect(clean).toEqual({
          ok: true,
          why: [],
          mediaMinor: m.media,
          unexplainedMinor: 0,
          ourCostMinor: m.fee + input(m).line.taxMinor,
        });

        const off = planted(m);
        const wrong = judgeInvoice(input(m, m.media + off));
        expect(wrong.why).toEqual([off > 0 ? 'more' : 'less']);
        expect(wrong.unexplainedMinor).toBe(off);

        // The fee is not named and only somewhere in a range: never less than what is planted.
        const unnamed = input({ ...m, knows: 'exact' }, m.media + off, true);
        const unsure = judgeInvoice(m.wide ? { ...unnamed, expected: null } : unnamed);
        expect(unsure.ok).toBe(false);
        if (!m.wide) {
          expect(Math.abs(unsure.unexplainedMinor ?? 0)).toBeGreaterThanOrEqual(Math.abs(off));
        }

        // The same amount moved into the fee, into the tax, or missing in the ledger.
        const good = input(m);
        const size = Math.abs(off);
        const asFee = {
          ...good.line,
          invoicedMinor: good.line.invoicedMinor + size + m.above,
          surchargeMinor: m.fee + size + m.above,
        };
        const asTax = {
          ...good.line,
          taxMinor: good.line.taxMinor + size + Math.ceil(good.line.invoicedMinor / 50) + 1,
        };
        for (const [bad, reason] of [
          [{ ...good, line: { ...asFee, taxMinor: 0 }, knownTaxBp: 0 }, 'surcharge_unexpected'],
          [{ ...good, line: asTax }, 'tax_unusual'],
          [{ ...good, ledger: { minor: m.media + off, currency: EUR } }, 'ledger'],
        ] as const) {
          expect(judgeInvoice(bad).why).toEqual([reason]);
        }
      }),
      { seed: 411_262, numRuns: 5_000 },
    );
    expect(lines).toBe(5_000);
  });

  it('no line fits that 1 % of the invoice or 1 % of the count calls wrong', async () => {
    const near = (of: number, by: number) => Math.max(0, of + by);
    /** By hand, in numbers: the three comparisons, each with its own 1 %. */
    const farApart = (first: number, second: number, of: number) =>
      Math.abs(first - second) > Math.floor(Math.max(0, of) / 100);
    const figures = fc
      .record({
        counted: fc.oneof(fc.integer({ min: 0, max: 400 }), fc.integer({ min: 0, max: 10 ** 9 })),
        fee: fc.constantFrom(0, 0, 37, 5_000),
        // Around 1 % and 2 % of what was counted, both ways.
        mediaBp: fc.integer({ min: -220, max: 220 }),
        ledgerBp: fc.integer({ min: -220, max: 220 }),
        mediaBy: fc.integer({ min: -2, max: 2 }),
        ledgerBy: fc.integer({ min: -2, max: 2 }),
      })
      .map((f) => ({
        ...f,
        media: near(f.counted, Math.trunc((f.counted * f.mediaBp) / 10_000) + f.mediaBy),
        booked: near(f.counted, Math.trunc((f.counted * f.ledgerBp) / 10_000) + f.ledgerBy),
      }));
    let fitting = 0;
    let wrong = 0;
    await fc.assert(
      fc.property(figures, ({ counted, fee, media, booked }) => {
        const verdict = judgeInvoice({
          counted: { minor: counted, currency: EUR, complete: true },
          line: { invoicedMinor: media + fee, surchargeMinor: fee, taxMinor: 0, currency: EUR },
          expected: { lowMinor: fee, highMinor: fee },
          ledger: { minor: booked, currency: EUR },
          knownTaxBp: null,
        });
        const fits =
          !farApart(media, counted, Math.min(media, counted)) &&
          !farApart(booked, counted, counted) &&
          // The rule of the customer's ledger: 1 % of the invoice.
          !farApart(media, booked, media);
        expect(verdict.ok).toBe(fits);
        expect(verdict.unexplainedMinor).toBe(media - counted);
        if (fits) fitting += 1;
        else wrong += 1;
      }),
      { seed: 411_291, numRuns: 3_000 },
    );
    // Both kinds were met, or the test said nothing.
    expect(Math.min(fitting, wrong)).toBeGreaterThan(300);
  });
});
