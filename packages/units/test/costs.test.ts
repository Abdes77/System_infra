// @vitest-environment node
// One case by name for each rule of the costs of a holding (TIP9S06).
import { describe, expect, it } from 'vitest';
import {
  expectedCosts,
  marginOf,
  reverseOf,
  stands,
  totalsOf,
  type UnitCostEntry,
  type UnitCostKind,
  UnitRefusal,
} from '../src/index.ts';

const MAX = Number.MAX_SAFE_INTEGER;
const eur = (amount: number) => ({ amount, currency: 'EUR' });

let next = 0;
function entry(amount: number, more: Partial<UnitCostEntry> = {}): UnitCostEntry {
  next += 1;
  return {
    id: `e${next}`,
    unitId: 'u',
    holdingId: 'h',
    kind: 'work',
    expected: false,
    amount: eur(amount),
    base: eur(amount),
    date: '2026-03-01',
    legalEntityId: 'l',
    source: { typeId: 'order', id: 'o', line: '1' },
    reverses: null,
    reversed: false,
    note: null,
    at: '2026-03-01T10:00:00.000Z',
    ...more,
  };
}

const expected = (amount: number, kind: UnitCostKind = 'work') =>
  entry(amount, { expected: true, kind });

/** The entry, taken back, and its taking back. */
function takenBack(one: UnitCostEntry): UnitCostEntry[] {
  return [
    { ...one, reversed: true },
    reverseOf(one, { id: `${one.id}-back`, at: '2026-03-02T10:00:00.000Z' }),
  ];
}

const totals = (...entries: UnitCostEntry[]) => totalsOf(entries, 'EUR');

function codeOf(run: () => unknown): string {
  try {
    run();
    return 'ok';
  } catch (error) {
    return error instanceof UnitRefusal ? error.code : 'another error';
  }
}

describe('totalsOf', () => {
  it('of nothing: nothing spent and nothing expected', () => {
    const none = totals();
    expect(none).toEqual({
      total: eur(0),
      expected: null,
      over: null,
      incomplete: false,
      byKind: {},
    });
    expect(expectedCosts(none)).toBeNull();
  });

  it('adds real entries, and nothing is expected', () => {
    expect(totals(entry(100), entry(50, { kind: 'part' }))).toEqual({
      total: eur(150),
      expected: null,
      over: null,
      incomplete: false,
      byKind: {
        work: { total: eur(100), expected: null },
        part: { total: eur(50), expected: null },
      },
    });
  });

  it('over and under: the total less all expected, which real entries do not use up', () => {
    expect(totals(entry(300), expected(100))).toMatchObject({ expected: eur(100), over: eur(200) });
    expect(totals(entry(30), expected(100))).toMatchObject({ expected: eur(100), over: eur(-70) });
    expect(totals(entry(30, { kind: 'part' }), expected(100))).toMatchObject({
      total: eur(30),
      over: eur(-70),
      byKind: {
        part: { total: eur(30), expected: null },
        work: { total: eur(0), expected: eur(100) },
      },
    });
  });

  it('an expected entry of 0 is an expectation', () => {
    expect(totals(entry(5), expected(0))).toMatchObject({ expected: eur(0), over: eur(5) });
  });

  it('with all expected ones taken back nothing is expected', () => {
    const got = totals(entry(70), ...takenBack(expected(100)));
    expect(got).toEqual({
      total: eur(70),
      expected: null,
      over: null,
      incomplete: false,
      byKind: { work: { total: eur(70), expected: null } },
    });
    expect(expectedCosts(got)).toBeNull();
  });

  it('a kind is there only when an entry of it stands', () => {
    expect(totals(...takenBack(entry(100, { kind: 'fee' }))).byKind).toEqual({});
  });

  it('taken back with a rate is worth nothing', () => {
    expect(totals(...takenBack(entry(100)))).toMatchObject({ total: eur(0), incomplete: false });
  });

  it('taken back without a rate makes nothing incomplete', () => {
    const got = totals(...takenBack(entry(100, { base: null })));
    expect(got).toMatchObject({ total: eur(0), incomplete: false });
  });

  it('an entry without a rate makes it incomplete and is in no sum', () => {
    const open = entry(999, { base: null, amount: { amount: 999, currency: 'SEK' } });
    expect(totals(entry(1), open)).toMatchObject({ total: eur(1), incomplete: true });
    const waited = totals(entry(1), { ...open, expected: true });
    expect(waited).toMatchObject({ expected: eur(0), over: eur(1), incomplete: true });
  });

  it('judges an entry that is taken back like any other: its holding and its currency', () => {
    const two = [entry(1), ...takenBack(entry(2, { holdingId: 'other' }))];
    expect(codeOf(() => totalsOf(two, 'EUR'))).toBe('mixed_holdings');
    const foreign = takenBack(entry(1, { base: { amount: 1, currency: 'SEK' } }));
    expect(codeOf(() => totals(...foreign))).toBe('other_currency');
  });

  it('refuses entries of two holdings, and takes one of them when it is named', () => {
    const two = [entry(1), entry(2, { holdingId: 'other' })];
    expect(codeOf(() => totalsOf(two, 'EUR'))).toBe('mixed_holdings');
    expect(totalsOf(two, 'EUR', 'h').total).toEqual(eur(1));
    expect(totalsOf(two, 'EUR', 'other').total).toEqual(eur(2));
    expect(totalsOf(two, 'EUR', 'nobody').total).toEqual(eur(0));
  });

  it('refuses a base in another currency; the amount may be in any', () => {
    const foreign = entry(1, { base: { amount: 1, currency: 'SEK' } });
    expect(codeOf(() => totals(foreign))).toBe('other_currency');
    const paid = entry(1, { amount: { amount: 11, currency: 'SEK' } });
    expect(totals(paid).total).toEqual(eur(1));
  });

  it('adds past 2^53 exactly, and refuses a result past it', () => {
    expect(totals(entry(MAX), entry(2), entry(-MAX)).total).toEqual(eur(2));
    expect(codeOf(() => totals(entry(MAX), entry(1)))).toBe('amount_too_large');
    expect(codeOf(() => totals(entry(MAX), expected(-1)))).toBe('amount_too_large');
  });

  it.each([1.5, Number.NaN, Number.POSITIVE_INFINITY, MAX + 1])('refuses the amount %s', (bad) => {
    expect(codeOf(() => totals(entry(bad)))).toBe('amount_invalid');
  });

  it('never gives -0', () => {
    const got = totals(entry(-0), expected(-0));
    for (const money of [got.total, got.expected, got.over]) {
      expect(Object.is(money?.amount, 0)).toBe(true);
    }
  });
});

describe('expectedCosts', () => {
  it('takes each kind with the larger: once the real one, once the expected one', () => {
    const got = totals(
      entry(300),
      expected(100),
      entry(10, { kind: 'part' }),
      expected(80, 'part'),
      entry(7, { kind: 'fee' }),
    );
    expect(expectedCosts(got)).toEqual(eur(300 + 80 + 7));
  });

  it('keeps a negative entry of a kind without an expectation', () => {
    const got = totals(entry(-40, { kind: 'other' }), expected(100));
    expect(expectedCosts(got)).toEqual(eur(60));
  });

  it('holds a taking back that is listed without its entry, as the total does', () => {
    const got = totals(entry(-100, { kind: 'fee', reverses: 'gone' }), expected(50));
    expect(got.total).toEqual(eur(-100));
    expect(expectedCosts(got)).toEqual(eur(-50));
    const margin = marginOf({
      holdingId: 'h',
      periodId: null,
      currency: 'EUR',
      net: { net: eur(1000), scheme: 'ordinary', taxOpen: false },
      costs: [entry(-100, { kind: 'fee', reverses: 'gone' }), expected(50)],
    });
    expect(margin.expected).toEqual({ costs: eur(-50), margin: eur(1050) });
  });

  it('takes the expectation over a negative entry of its kind', () => {
    expect(expectedCosts(totals(entry(-40), expected(100)))).toEqual(eur(100));
    expect(expectedCosts(totals(entry(-40), expected(-100)))).toEqual(eur(-40));
  });

  it('refuses a result past 2^53', () => {
    const got = totals(expected(MAX), expected(-1, 'part'));
    expect(expectedCosts(got)).toEqual(eur(MAX));
    const over = totals(expected(MAX), expected(-1, 'part'), entry(1, { kind: 'fee' }));
    expect(codeOf(() => expectedCosts(over))).toBe('amount_too_large');
  });
});

describe('stands and reverseOf', () => {
  it('an entry taken back and a taking back do not stand', () => {
    expect([entry(1), ...takenBack(entry(1))].map(stands)).toEqual([true, false, false]);
  });

  it('negates both amounts and keeps everything else, extra members too', () => {
    const row = Object.freeze({
      ...entry(100, { expected: true, amount: { amount: 1100, currency: 'SEK' }, note: 'x' }),
      rate: '11.000000000000',
      rateOn: '2026-03-01',
    });
    const back = reverseOf(row, { id: 'b', at: '2026-04-01T00:00:00.000Z' });
    expect(back).toEqual({
      ...row,
      id: 'b',
      at: '2026-04-01T00:00:00.000Z',
      note: null,
      amount: { amount: -1100, currency: 'SEK' },
      base: eur(-100),
      reverses: row.id,
      reversed: false,
    });
    expect(back.rate).toBe(row.rate);
    expect(reverseOf(row, { id: 'b', at: row.at, note: 'why' }).note).toBe('why');
  });

  it('leaves a missing base missing, and gives no -0', () => {
    const back = reverseOf(entry(0, { base: null }), { id: 'b', at: 'x' });
    expect(back.base).toBeNull();
    expect(Object.is(back.amount.amount, 0)).toBe(true);
  });

  it('refuses a taking back and an entry taken back already', () => {
    const [gone, back] = takenBack(entry(1)) as [UnitCostEntry, UnitCostEntry];
    const again = { id: 'b', at: 'x' };
    expect(codeOf(() => reverseOf(back, again))).toBe('is_reversal');
    expect(codeOf(() => reverseOf(gone, again))).toBe('already_reversed');
  });

  it('says is_reversal for an entry that is a taking back and taken back', () => {
    const both = entry(1, { reverses: 'e0', reversed: true });
    expect(codeOf(() => reverseOf(both, { id: 'b', at: 'x' }))).toBe('is_reversal');
  });

  it('refuses an amount that is no whole number', () => {
    expect(codeOf(() => reverseOf(entry(1.5), { id: 'b', at: 'x' }))).toBe('amount_invalid');
  });
});
