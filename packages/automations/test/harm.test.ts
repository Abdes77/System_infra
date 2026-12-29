// @vitest-environment node
// `harm` from totals against `reference.ts`, which goes unit by unit; and what the cases do not show.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { harm, RARER_LEAST, UNITS_LEAST } from '../src/harm.ts';
import type { StageTotals, Total } from '../src/index.ts';
import { harmByUnits, type UnitStage } from './reference.ts';

const totalOf = (units: readonly number[]): Total => ({
  n: units.length,
  sum: units.reduce((sum, y) => sum + y, 0),
  squares: units.reduce((sum, y) => sum + y * y, 0),
});
const totalsOf = (stages: readonly UnitStage[]): StageTotals[] =>
  stages.map((s) => ({ share: s.share, new: totalOf(s.new), old: totalOf(s.old) }));

/** Relative; the last part only for a number that is zero but for the rounding of its sum. */
const isClose = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.abs(b) + 1e-13;

const TYPES = ['share', 'grade', 'ratio'] as const;
const better = fc.constantFrom('more' as const, 'less' as const);
const share = fc.oneof(
  fc.constantFrom(0.05, 0.15, 0.5, 0.9),
  fc.integer({ min: 1, max: 99 }).map((c) => c / 100),
);
const RESULTS = {
  share: fc.oneof(
    fc.constantFrom(0, 1),
    fc.integer({ min: 0, max: 20 }).map((n) => n / 20),
  ),
  grade: fc.integer({ min: 1, max: 5 }),
  ratio: fc.oneof(
    fc.constant(0),
    fc.integer({ min: 0, max: 1000 }).map((n) => n / 100),
  ),
};
const MEANS = {
  share: fc.integer({ min: 1, max: 99 }).map((n) => n / 100),
  grade: fc.integer({ min: 10, max: 50 }).map((n) => n / 10),
  ratio: fc.integer({ min: 1, max: 300 }).map((n) => n / 100),
};
const trialOf = (type: (typeof TYPES)[number]) => {
  const units = fc.array(RESULTS[type], { minLength: 1, maxLength: 120 });
  const stage = fc.record({
    share: type === 'grade' ? fc.constant(0.5) : share,
    new: units,
    old: units,
  });
  return fc.record({
    stages: fc.array(stage, { minLength: 1, maxLength: 4 }),
    mean: MEANS[type],
    better,
  });
};

describe('harm against the calculation unit by unit', () => {
  it.each(TYPES)('agrees to 1e-9 on 200 trials over 1 to 4 stages, type %s', async (type) => {
    const seen = new Set<string>();
    // It answers a promise: not awaited, a failure would not belong to this test.
    await fc.assert(
      fc.property(trialOf(type), ({ stages, mean, better }) => {
        const wanted = harmByUnits(stages, mean, better);
        // Without any spread only the rounding of the totals is left to compare.
        fc.pre(wanted.s > 1e-3);
        const count = (side: 'new' | 'old') =>
          stages.reduce((n, s) => n + s[side].filter((y) => y !== 0).length, 0);
        const nonZero = { new: count('new'), old: count('old') };
        const answer = harm(totalsOf(stages), {
          mean,
          type,
          better,
          ...(type === 'ratio' ? { nonZero } : {}),
        });
        expect(isClose(answer.harm, wanted.H), `H ${answer.harm}, ${wanted.H}`).toBe(true);
        expect(isClose(answer.lower, wanted.L), `L ${answer.lower}, ${wanted.L}`).toBe(true);
        const s = (answer.harm - answer.lower) / wanted.root;
        expect(isClose(s, wanted.s), `s ${s}, ${wanted.s}`).toBe(true);
        expect(answer.worse).toBe(answer.enough && answer.lower > 0);
        seen.add(`${stages.length} ${better}`);
      }),
      { seed: 44106, numRuns: 200 },
    );
    expect(seen.size).toBe(8);
  });
});

describe('harm', () => {
  const same = (n: number, y: number): Total => totalOf(new Array(n).fill(y));
  const p = { mean: 0.5, type: 'share', better: 'more' } as const;

  it('has the two limits of "enough" for S06', () => {
    expect([UNITS_LEAST, RARER_LEAST]).toEqual([50, 30]);
  });

  it('needs 50 units, and 30 of the rarer outcome, on each side over the stages together', () => {
    const enough = (counts: [number, number][], mean: number, type: 'share' | 'grade') =>
      harm(
        counts.map(([n, o]) => ({ share: 0.5, new: same(n, 1), old: same(o, 1) })),
        { mean, type, better: 'more' },
      ).enough;
    expect(enough([[60, 60]], 0.5, 'share')).toBe(true);
    expect(enough([[59, 60]], 0.5, 'share')).toBe(false);
    expect(enough([[60, 59]], 0.5, 'share')).toBe(false);
    expect(
      enough(
        [
          [30, 10],
          [30, 50],
        ],
        0.5,
        'share',
      ),
    ).toBe(true);
    expect(
      enough(
        [
          [25, 1],
          [25, 49],
        ],
        3,
        'grade',
      ),
    ).toBe(true);
    expect(
      enough(
        [
          [25, 1],
          [25, 48],
        ],
        3,
        'grade',
      ),
    ).toBe(false);
    // 1 − 0.8 is not 0.2 in a computer; 80 % behaves as 20 % does (plan P14).
    for (const mean of [0.2, 0.8]) {
      expect(enough([[150, 150]], mean, 'share')).toBe(true);
      expect(enough([[149, 150]], mean, 'share')).toBe(false);
    }
  });

  it('is never worse by rounding when every unit is like the mean', () => {
    for (const mean of [0.1, 0.3, 0.7, 1 / 3, 1.1, 2.3]) {
      for (const share of [0.05, 0.15, 0.5, 0.9]) {
        for (const better of ['more', 'less'] as const) {
          for (const n of [50, 77, 1000, 12_345]) {
            const answer = harm([{ share, new: same(n, mean), old: same(2 * n, mean) }], {
              mean,
              type: 'ratio',
              better,
              nonZero: { new: n, old: 2 * n },
            });
            expect(answer).toMatchObject({ enough: true, harm: 0, worse: false });
          }
        }
      }
    }
  });

  it('refuses what no trial can hand in, also when there are too few units', () => {
    const few = { share: 0.5, new: same(3, 1), old: same(3, 1) };
    const wrong: [StageTotals[], Parameters<typeof harm>[1]][] = [
      [[few], { mean: 1, type: 'ratio', better: 'more' }],
      [[], { mean: 1, type: 'ratio', better: 'more' }],
      [[few], { mean: 1, type: 'ratio', better: 'more', nonZero: { new: 1.5, old: 3 } }],
      [[few], { mean: 1, type: 'ratio', better: 'more', nonZero: { new: 3, old: Number.NaN } }],
      [[{ ...few, share: Number.NaN }], p],
      [[{ ...few, share: -0.1 }], p],
      [[few, { ...few, share: 1.2 }], p],
      [[{ ...few, share: 0.9 }], { ...p, type: 'grade' }],
      [[few], { ...p, mean: Number.NaN }],
      [[{ ...few, new: { ...few.new, n: Number.POSITIVE_INFINITY } }], p],
      [[{ ...few, old: { ...few.old, n: 2.5 } }], p],
      [[{ ...few, old: { ...few.old, sum: Number.NEGATIVE_INFINITY } }], p],
      [[{ ...few, new: { ...few.new, squares: Number.NaN } }], p],
    ];
    for (const [stages, facts] of wrong) expect(() => harm(stages, facts)).toThrow(TypeError);
  });
});
