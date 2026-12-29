// @vitest-environment node
// What holds for every verdict, beside the frozen cases of `cases/verdict.json` (rules section 3).
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { GoalRules, Key, VerdictInput } from '../src/contract.ts';
import { verdictOf } from '../src/index.ts';
import { AMOUNT, frozen, hitsOf, RUN, SHARE, stagesFor } from './generate.ts';

const inputFor = (goal: GoalRules): fc.Arbitrary<VerdictInput> =>
  fc
    .constantFrom<Key[][]>(['b'], ['b', 'c'], ['b', 'c', 'd'])
    .chain((challengers) =>
      fc.record({
        goal: fc.constantFrom<GoalRules[]>(goal, { ...goal, better: 'less' }),
        guards: fc.array(
          fc.record({
            goal: fc.constantFrom<GoalRules[]>(SHARE, { ...SHARE, better: 'less' }),
            stages: stagesFor(SHARE, challengers),
          }),
          { maxLength: 2 },
        ),
        stages: stagesFor(goal, challengers),
        challengers: fc.constant(challengers),
        drawnCounts: fc.constant([]),
        days: fc.integer({ min: 0, max: 20 }),
        minDays: fc.integer({ min: 0, max: 14 }),
        complete: fc.boolean(),
        watching: fc.boolean(),
      }),
    )
    .map((input) => ({ ...input, uncut: input.stages }));

const plain: VerdictInput = {
  goal: SHARE,
  guards: [],
  stages: [
    {
      shares: { a: 1, b: 1, c: 1 },
      totals: { a: hitsOf(4000, 400), b: hitsOf(4000, 400), c: hitsOf(4000, 400) },
    },
  ],
  challengers: ['b', 'c'],
  drawnCounts: [],
  days: 10,
  minDays: 7,
  complete: false,
  watching: false,
};

describe.each([
  ['share', SHARE],
  ['amount', AMOUNT],
])('verdictOf, measure %s', (_, goal) => {
  it('names only a winner that is not dropped, has enough and has run for minDays', async () => {
    let winners = 0;
    let drops = 0;
    await fc.assert(
      fc.property(inputFor(goal), (input) => {
        const { state, winner, drop, leads } = verdictOf(input);
        expect(winner !== null).toBe(state === 'winner');
        for (const { key, goal: by } of drop) {
          drops += 1;
          expect(input.challengers).toContain(key);
          if (by === 0) expect(leads[key]).toMatchObject({ enough: true });
        }
        if (winner === null) return;
        winners += 1;
        expect(drop.map(({ key }) => key)).not.toContain(winner);
        expect(leads[winner]?.enough).toBe(true);
        expect(leads[winner]?.low).toBeGreaterThan(0);
        expect(input.days).toBeGreaterThanOrEqual(input.minDays);
      }),
      RUN,
    );
    // Else the property would hold for want of a winner.
    expect(winners).toBeGreaterThan(30);
    expect(drops).toBeGreaterThan(100);
  });

  it('is the same when all shares are scaled', async () => {
    await fc.assert(
      fc.property(inputFor(goal), fc.constantFrom(0.01, 0.3, 7, 100), (input, by) => {
        const scale = (stages: VerdictInput['stages']) =>
          stages.map(({ shares, totals }) => ({
            shares: Object.fromEntries(Object.entries(shares).map(([k, share]) => [k, share * by])),
            totals,
          }));
        const { leads: _scaled, ...got } = verdictOf({
          ...input,
          stages: scale(input.stages),
          uncut: scale(input.stages),
          guards: input.guards.map((guard) => ({ ...guard, stages: scale(guard.stages) })),
        });
        const { leads: _leads, ...wanted } = verdictOf(input);
        expect(got).toEqual(wanted);
      }),
      RUN,
    );
  });

  it('changes no input', async () => {
    await fc.assert(
      fc.property(inputFor(goal), (input) => {
        const before = structuredClone(input);
        verdictOf(frozen(input));
        expect(input).toEqual(before);
      }),
      RUN,
    );
  });
});

describe('verdictOf', () => {
  it('answers in the order b, c, d, whatever the order of the challengers', () => {
    const worse: VerdictInput = {
      ...plain,
      stages: [
        {
          shares: { a: 1, b: 1, c: 1 },
          totals: { a: hitsOf(4000, 800), b: hitsOf(4000, 200), c: hitsOf(4000, 200) },
        },
      ],
    };
    const turned = verdictOf({ ...worse, challengers: ['c', 'b'] });
    expect(turned).toEqual(verdictOf(worse));
    expect(turned.drop.map(({ key }) => key)).toEqual(['b', 'c']);
    const better = verdictOf({
      ...worse,
      goal: { ...SHARE, better: 'less' },
      challengers: ['c', 'b'],
    });
    expect(better).toMatchObject({ state: 'winner', winner: 'b' });
  });

  it('says that the leads differ when both baselines are 0 and neither has a size', () => {
    const goal = { ...AMOUNT, baseline: 0, uncutBaseline: 0 };
    const stages = [
      { shares: { a: 1, b: 1 }, totals: { a: hitsOf(4000, 400), b: hitsOf(4000, 800) } },
    ];
    expect(verdictOf({ ...plain, goal, stages, uncut: stages, challengers: ['b'] })).toMatchObject({
      state: 'winner',
      leadsDiffer: true,
    });
  });

  it.each<[string, object]>([
    ['goal.measure', { goal: { ...SHARE, measure: 'rate' } }],
    ['guards[0].goal.baseline', { guards: [{ goal: { ...SHARE, baseline: -1 }, stages: [] }] }],
    [
      'guards[0].stages[0].totals.b.n',
      {
        guards: [
          { goal: SHARE, stages: [{ shares: { a: 1, b: 1 }, totals: { b: hitsOf(1.5, 0) } }] },
        ],
      },
    ],
    [
      'stages[0].totals.c.hits',
      { stages: [{ shares: { a: 1, c: 1 }, totals: { c: { ...hitsOf(9, 1), hits: 10 } } }] },
    ],
    // `d` was dropped, but its share still counts for the number at the start.
    ['stages[0].shares.d', { stages: [{ shares: { a: 1, d: Number.NaN }, totals: {} }] }],
    [
      'uncut[0].totals.b.sum',
      { goal: AMOUNT, uncut: [{ shares: {}, totals: { b: { n: 1, hits: 0 } } }] },
    ],
    [
      'drawnCounts[1].counts.b',
      {
        drawnCounts: [
          { shares: {}, counts: {} },
          { shares: {}, counts: { b: -1 } },
        ],
      },
    ],
    ['drawnCounts[0].shares.a', { drawnCounts: [{ shares: { a: -1 }, counts: {} }] }],
    ['days', { days: Number.NaN }],
    ['minDays', { minDays: -1 }],
    ['challengers', { challengers: ['a', 'b'] }],
    ['challengers', { challengers: ['b', 'b'] }],
    ['challengers', { challengers: ['e'] }],
  ])('refuses %s and names itself', (path, change) => {
    expect(() => verdictOf({ ...plain, ...change } as VerdictInput)).toThrow(
      new TypeError(`verdictOf: ${path}`),
    );
  });
});
