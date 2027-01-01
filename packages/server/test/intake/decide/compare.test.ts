// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { compareObject, MAX_MONEY_FIELDS } from '../../../src/intake/decide/compare.ts';
import type { CompareRow } from '../../../src/intake/decide/types.ts';
import { compareSuite } from './suites/compare.ts';

compareSuite({ compareObject });

describe('Q40.612 a large source', () => {
  it('adds up 250,000 rows handed over one at a time', () => {
    const count = 250_000;
    const money = { amount: 3, currency: 'EUR' };
    function* rows(): Generator<CompareRow> {
      // One row object for all: a function that kept rows would see them all as the last one.
      const row: CompareRow = {
        link: 'here',
        held: false,
        skipped: null,
        money: [{ source: money, here: money, open: false }],
      };
      for (let i = 0; i < count; i++) {
        row.link = i % 5 === 0 ? 'away' : 'here';
        yield row;
      }
    }
    const got = compareObject({
      read: count,
      rows: rows(),
      moneyFieldIds: ['total'],
      vendorCount: null,
      goneThere: 0,
      onlyHere: 0,
      openFields: 0,
    });
    expect(MAX_MONEY_FIELDS).toBe(10);
    expect(got).toMatchObject({ linked: 200_000, notHere: 50_000, unexplained: 0, agrees: true });
    expect(got.money[0]?.sums).toEqual([
      { currency: 'EUR', source: 750_000, linked: 600_000, here: 600_000 },
    ]);
  });
});
