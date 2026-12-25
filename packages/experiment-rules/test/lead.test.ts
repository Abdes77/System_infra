// @vitest-environment node
// What holds for every lead, beside the frozen cases of `cases/lead.json` (rules section 2).
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { GoalRules, StageTotals, Total } from '../src/contract.ts';
import { leadOf } from '../src/index.ts';
import { boundOf } from '../src/lead.ts';
import { AMOUNT, add, frozen, hitsOf, RUN, SHARE, stagesFor, totalFor } from './generate.ts';
import { boundOf as referenceBound } from './reference.ts';

const goals: [string, GoalRules][] = [
  ['share', SHARE],
  ['amount', AMOUNT],
];
const error = fc.double({ min: 1e-6, max: 0.49, noNaN: true });

/** The same lead but for rounding, measured by the baseline: a lead near 0 has no digits of its own. */
function expectSame(got: ReturnType<typeof leadOf>, wanted: typeof got, goal: GoalRules) {
  expect(got.units).toBe(wanted.units);
  expect(got.enough).toBe(wanted.enough);
  expect(got.uncutLead === null).toBe(wanted.uncutLead === null);
  for (const name of ['lead', 'low', 'high', 'uncutLead'] as const) {
    const off = Math.abs((got[name] ?? 0) - (wanted[name] ?? 0));
    expect(off).toBeLessThanOrEqual(1e-9 * Math.max(goal.baseline, Math.abs(wanted[name] ?? 0)));
  }
}

describe.each(goals)('leadOf, measure %s', (_, goal) => {
  const stages = stagesFor(goal, ['b']);

  it('is the same when all shares are scaled', async () => {
    await fc.assert(
      fc.property(stages, error, fc.double({ min: 1e-4, max: 1e4, noNaN: true }), (s, e, by) => {
        const scaled = s.map(({ shares, totals }) => ({
          shares: { a: (shares.a ?? 0) * by, b: (shares.b ?? 0) * by },
          totals,
        }));
        expectSame(leadOf(scaled, goal, 'b', e, scaled), leadOf(s, goal, 'b', e, s), goal);
      }),
      RUN,
    );
  });

  it('turns its signs when `better` is the other one', async () => {
    await fc.assert(
      fc.property(stages, error, (s, e) => {
        const more = leadOf(s, goal, 'b', e, s);
        const less = leadOf(s, { ...goal, better: 'less' }, 'b', e, s);
        // `===`, because 0 and -0 are the same lead.
        expect(less.lead === -more.lead).toBe(true);
        expect(less.low === -more.high).toBe(true);
        expect(less.high === -more.low).toBe(true);
        expect(less.uncutLead === (more.uncutLead === null ? null : -more.uncutLead)).toBe(true);
        expect([less.units, less.enough]).toEqual([more.units, more.enough]);
      }),
      RUN,
    );
  });

  it('is not changed by a stage in which one of both has a share of 0', async () => {
    await fc.assert(
      fc.property(stages, stages, error, fc.constantFrom('a', 'b'), (s, others, e, without) => {
        const unseen = others.map((stage) => ({
          ...stage,
          shares: { ...stage.shares, [without]: 0 },
        }));
        const lead = leadOf(s, goal, 'b', e, s);
        expect(leadOf([...s, ...unseen], goal, 'b', e, [...unseen, ...s])).toEqual(lead);
      }),
      RUN,
    );
  });

  it('lies between its bounds', async () => {
    await fc.assert(
      fc.property(stages, error, (s, e) => {
        const { low, lead, high } = leadOf(s, goal, 'b', e);
        expect(low).toBeLessThanOrEqual(lead);
        expect(lead).toBeLessThanOrEqual(high);
      }),
      RUN,
    );
  });

  it('is the same when one stage is told as two with the same shares', async () => {
    const part = fc.record({ a: totalFor(goal), b: totalFor(goal) });
    await fc.assert(
      fc.property(stages, part, part, error, (s, one, other, e) => {
        const shares = { a: 70, b: 30 };
        const whole = { a: add(one.a, other.a), b: add(one.b, other.b) };
        const asOne = [...s, { shares, totals: whole }];
        const asTwo = [...s, { shares, totals: one }, { shares, totals: other }];
        expectSame(leadOf(asTwo, goal, 'b', e, asTwo), leadOf(asOne, goal, 'b', e, asOne), goal);
      }),
      RUN,
    );
  });

  it('has narrower bounds with more error, from 0.000001 to 0.05 and 50 units per version', async () => {
    const small = fc.double({ min: 1e-6, max: 0.05, noNaN: true });
    await fc.assert(
      fc.property(stagesFor(goal, ['b'], 50), small, small, (s, one, other) => {
        const wide = leadOf(s, goal, 'b', Math.min(one, other));
        const narrow = leadOf(s, goal, 'b', Math.max(one, other));
        expect(narrow.high - narrow.low).toBeLessThanOrEqual((wide.high - wide.low) * (1 + 1e-12));
      }),
      RUN,
    );
  });

  it('changes no input', async () => {
    await fc.assert(
      fc.property(stages, error, (s, e) => {
        const before = structuredClone(s);
        leadOf(frozen(s), frozen({ ...goal }), 'b', e, s);
        expect(s).toEqual(before);
      }),
      RUN,
    );
  });
});

describe('boundOf', () => {
  it('is R of the reference, which is written in another form', () => {
    for (const units of [2, 100, 3087, 1e6]) {
      for (const e of [1e-6, 0.0125 / 9, 0.025, 0.4]) {
        const wanted = referenceBound(units, 0.7, e);
        expect(Math.abs(boundOf(units, 0.7, e) / wanted - 1)).toBeLessThan(1e-12);
      }
    }
  });

  it('falls with more units', () => {
    for (const e of [1e-6, 0.025, 0.4]) {
      for (let units = 1; units < 1e9; units *= 1.7) {
        expect(boundOf(units * 1.7, 1, e)).toBeLessThan(boundOf(units, 1, e));
      }
    }
  });
});

describe('leadOf refuses', () => {
  const total = hitsOf(100, 10);
  const stage = (b: unknown, shares: unknown = { a: 1, b: 1 }) =>
    [{ shares, totals: { a: total, b } }] as unknown as StageTotals[];
  const call = (stages: StageTotals[], goal: object = {}, key = 'b', e = 0.025) =>
    leadOf(stages, { ...SHARE, ...goal } as GoalRules, key as 'b', e);

  it.each<[string, () => unknown]>([
    ['stages[0].totals.b.n', () => call(stage({ ...total, n: '100' }))],
    ['stages[0].totals.b.sum', () => call(stage({ ...total, sum: '10' }))],
    ['stages[0].totals.b.squares', () => call(stage({ ...total, squares: undefined }))],
    ['stages[0].totals.b.squares', () => call(stage({ n: 0, sum: 0, squares: 1, hits: 0 }))],
    // Also where the stage is left out of the figures.
    ['stages[0].totals.b.hits', () => call(stage({ ...total, hits: -1 }, { a: 1, b: 0 }))],
    ['stages[0].shares.a', () => call(stage(total, { a: Number.NaN, b: 1 }))],
    ['stages[0].shares.b', () => call(stage(total, { a: 1, b: '1' }))],
    ['goal.measure', () => call(stage(total), { measure: 'other' })],
    ['goal.better', () => call(stage(total), { better: 'higher' })],
    ['goal.tolerance', () => call(stage(total), { tolerance: -0.1 })],
    ['goal.uncutBaseline', () => call(stage(total), { uncutBaseline: Number.NaN })],
    ['key', () => call(stage(total), {}, 'e')],
    ['error', () => call(stage(total), {}, 'b', Number.NaN)],
  ])('%s', (path, refused) => {
    expect(refused).toThrow(new TypeError(`leadOf: ${path}`));
  });

  it('nothing in squares that are short by rounding only', () => {
    const almost: Total = { n: 1000, sum: 1e6, squares: 1e9 * (1 - 0.9e-9), hits: 1000 };
    const stages = [{ shares: { a: 1, b: 1 }, totals: { a: almost, b: almost } }];
    expect(leadOf(stages, { ...AMOUNT, baseline: 1000 }, 'b', 0.025)).toMatchObject({
      lead: 0,
      // Without rounding up to 0 the variance is negative here, and no bound a number.
      low: 0,
      high: 0,
      enough: true,
    });
  });
});
