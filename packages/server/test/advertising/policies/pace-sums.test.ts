// The list of what ran (Q41.1306): the cases, and that a shortened list never opens room.
import { describe, expect, it } from 'vitest';
import { seeded } from '../../../../ads-signals/test/random.ts';
import { mostAccount, type PaceInput } from '../../../src/advertising/pace.ts';
import { paceAt, sumAgo, withSum } from '../../../src/advertising/policies/pace-sums.ts';
import type { SumEntry } from '../../../src/advertising/policies/types.ts';
import { cases, type PaceSumsCase } from './cases/cases.ts';

const HOUR = 3_600_000;

function answer(one: PaceSumsCase): unknown {
  switch (one.fn) {
    case 'sumAgo':
      return sumAgo(...one.args);
    case 'withSum':
      return withSum(...one.args);
    case 'paceAt':
      return paceAt(...one.args);
  }
}

describe('the cases of the sums', () => {
  const all = cases('pace-sums');

  it('are there', () => {
    expect(all.length).toBeGreaterThanOrEqual(33);
  });

  it.each(all)('$id $title', (one) => {
    const given = JSON.stringify(one.args);
    expect(answer(one)).toEqual(one.expect);
    expect(JSON.stringify(one.args)).toBe(given);
  });
});

const T0 = Date.parse('2026-12-01T00:00:00.000Z');
const iso = (at: number) => new Date(at).toISOString();

/** What the account may reach with these sums, `hours` after the last of them. */
function room(entries: readonly SumEntry[], now: number): number {
  const input: PaceInput = {
    now: iso(now),
    fullDailyMinor: 2400,
    firstActiveAt: '2026-10-01T00:00:00.000Z',
    items: [],
    sumAgoMinor: 0,
    idle: true,
  };
  return mostAccount(paceAt(input, entries, iso(now)));
}

describe('a list of more than 200 sums', () => {
  // Each kind of list a day can write: anything, cuts only, cuts with gaps, one sum with gaps.
  const kinds: [string, (index: number, random: ReturnType<typeof seeded>) => number][] = [
    ['anything', (_, random) => (random.chance(20) ? 0 : random.between(1, 2000))],
    ['cuts only', (index) => 2000 - index],
    ['cuts with gaps', (index) => (index % 2 === 0 ? 2000 - index : 0)],
    ['one sum with gaps', (index) => (index % 2 === 0 ? 1000 : 0)],
  ];

  it.each(kinds)('stays at 200 and never opens room: %s', (_, minorOf) => {
    let shortened = 0;
    for (let seed = 1; seed <= 12; seed += 1) {
      const random = seeded(seed);
      // Half of the lists begin with a sum that is long over 48 hours old.
      const whole: SumEntry[] = [
        { at: iso(T0 - (seed % 2 === 0 ? 900 : 1) * HOUR), minor: random.between(500, 2500) },
      ];
      let kept: SumEntry[] = [...whole];
      let at = T0;
      for (let index = 0; index < 260; index += 1) {
        at += random.between(1, 600_000);
        const next = { at: iso(at), minor: minorOf(index, random) };
        if (next.minor !== whole.at(-1)?.minor) whole.push(next);
        const before = sumAgo(kept, iso(at));
        kept = withSum(kept, next, iso(at));
        expect(kept.length).toBeLessThanOrEqual(200);
        expect(kept.at(-1)?.minor).toBe(next.minor);
        // Only this sum itself can be a new lowest one.
        const after = sumAgo(kept, iso(at)).sumAgoMinor;
        expect([before.sumAgoMinor, next.minor]).toContain(after);
      }
      if (whole.length > 200) shortened += 1;
      for (let hours = 0; hours <= 100; hours += 1) {
        const now = at + hours * HOUR;
        expect(room(kept, now)).toBeLessThanOrEqual(room(whole, now));
      }
    }
    expect(shortened).toBe(12);
  });
});

describe('what no case names', () => {
  it('notes no 0 in an account of which nothing ever ran', () => {
    expect(withSum([], { at: iso(T0), minor: 0 }, iso(T0))).toEqual([]);
  });

  it('reads entries in any order', () => {
    const entries = [3, 60, 50, 1].map((hours) => ({ at: iso(T0 - hours * HOUR), minor: hours }));
    const inOrder = entries.toSorted((a, b) => (a.at < b.at ? -1 : 1));
    expect(sumAgo(entries, iso(T0))).toEqual({ sumAgoMinor: 50, idle: false });
    const next = { at: iso(T0), minor: 7 };
    expect(withSum(entries, next, iso(T0))).toEqual(withSum(inOrder, next, iso(T0)));
  });

  it('refuses a sum that is no whole amount, and an instant without a zone', () => {
    expect(() => withSum([], { at: iso(T0), minor: 0.5 }, iso(T0))).toThrow(/^pace: wrong minor$/);
    expect(() => sumAgo([], '2026-12-10T12:00:00')).toThrow(/^pace: wrong now$/);
  });
});
