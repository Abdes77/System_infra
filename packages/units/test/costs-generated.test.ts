// @vitest-environment node
// The totals, the outlook and the margin against a second calculation (test/reference-costs.ts).
import { describe, expect, it } from 'vitest';
import {
  expectedCosts,
  marginOf,
  totalsOf,
  UNIT_COST_KINDS,
  type UnitCostEntry,
} from '../src/index.ts';
import { mulberry32 } from './random.ts';
import { refExpectedCosts, refMargin, refTotals } from './reference-costs.ts';

/** A text that does not depend on the order of the members. */
function stable(value: unknown): string {
  if (typeof value !== 'object' || value === null) return JSON.stringify(value);
  const members = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${members.map(([k, v]) => `${k}:${stable(v)}`).join()}}`;
}

/** Up to 14 entries of two holdings, some without a rate, some taken back. */
function entries(random: () => number): UnitCostEntry[] {
  const below = (n: number) => Math.floor(random() * n);
  // Few kinds in a list, so that real and expected meet.
  const kinds = Array.from({ length: 1 + below(3) }, () => UNIT_COST_KINDS[below(11)]);
  const list: UnitCostEntry[] = [];
  const length = below(10);
  for (let i = 0; i < length; i += 1) {
    const size = random() < 0.3 ? 1000 : 1_000_000_000_000;
    const amount = below(size + 1) * (random() < 0.15 ? -1 : 1);
    const money = { amount, currency: 'EUR' };
    const one: UnitCostEntry = {
      id: `e${i}`,
      unitId: 'u',
      holdingId: random() < 0.7 ? 'h1' : 'h2',
      kind: kinds[below(kinds.length)] as UnitCostEntry['kind'],
      expected: random() < 0.35,
      amount: money,
      base: random() < 0.08 ? null : money,
      date: '2026-03-01',
      legalEntityId: 'l',
      source: { typeId: 't', id: 's' },
      reverses: null,
      reversed: false,
      note: null,
      at: '2026-03-01T00:00:00.000Z',
    };
    // A taking back that is listed without the entry it takes back.
    if (random() < 0.05) one.reverses = `gone${i}`;
    list.push(one);
    if (one.reverses === null && random() < 0.25) {
      const back = { amount: 0 - amount, currency: 'EUR' };
      one.reversed = true;
      list.push({
        ...one,
        id: `r${i}`,
        amount: back,
        base: one.base && back,
        reverses: one.id,
        reversed: false,
      });
    }
  }
  return list;
}

describe('TIP9-K1 costs: 20,000 generated lists of entries', () => {
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  let counted = 0;
  const seen = { incomplete: 0, tax_open: 0, complete: 0, expected: 0 };

  it.each(SEEDS)('2,000 lists, seed %i', (seed) => {
    const random = mulberry32(seed);
    let differences = 0;
    for (let n = 0; n < 2000; n += 1) {
      const list = entries(random);
      const holdingId = random() < 0.8 ? 'h1' : 'h2';
      const totals = totalsOf(list, 'EUR', holdingId);
      if (stable(totals) !== stable(refTotals(list, 'EUR', holdingId))) differences += 1;
      // Without a name, the list of the one holding says the same.
      const alone = list.filter((e) => e.holdingId === holdingId);
      if (stable(totalsOf(alone, 'EUR')) !== stable(totals)) differences += 1;
      const outlook = refExpectedCosts(list, 'EUR', holdingId);
      if (stable(expectedCosts(totals)) !== stable(outlook)) differences += 1;
      const taxOpen = random() < 0.3;
      const asked = {
        holdingId,
        periodId: random() < 0.5 ? null : 'p',
        currency: 'EUR',
        net: {
          net: {
            amount: Math.floor(random() * 3e12),
            currency: random() < 0.1 ? 'SEK' : 'EUR',
          },
          scheme: taxOpen ? null : 'ordinary',
          taxOpen,
        },
        costs: list,
      };
      const got = marginOf(asked);
      if (stable(got) !== stable(refMargin(asked))) differences += 1;
      seen[got.state] += 1;
      if (got.expected) seen.expected += 1;
      counted += 1;
    }
    expect(differences).toBe(0);
  });

  it('counted 20,000', () => {
    expect(counted).toBe(20_000);
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(1000);
  });
});
