// @vitest-environment node
// Student's t against printed values and against an area worked out by `reference.ts`; `harmOfTenants`
// against the same area; `tenantsOnNew` over every number of tenants a trial can have.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { harmOfTenants, tenantsOnNew } from '../src/index.ts';
import { lnGamma, studentAbove } from '../src/student.ts';
import { studentAboveByArea, welchByArea } from './reference.ts';

describe("Student's t", () => {
  it.each([
    [1, 31.821],
    [2, 6.965],
    [5, 3.365],
    [10, 2.764],
    [20, 2.528],
    [30, 2.457],
    [60, 2.39],
    [120, 2.358],
  ])('the printed one-sided point of 0.01 for %i degrees of freedom', (freedom, point) => {
    // Three digits of 0.01: 0.0100.
    expect(studentAbove(point, freedom).toPrecision(3)).toBe('0.0100');
    expect(1 - studentAbove(-point, freedom)).toBeCloseTo(0.01, 4);
  });

  it('is one half at 0, and the arcus tangent for 1 degree of freedom', () => {
    for (const freedom of [1, 2.5, 28, 1000]) expect(studentAbove(0, freedom)).toBe(0.5);
    for (const t of [-50, -1, 0.01, 1, 3, 400]) {
      expect(Math.abs(studentAbove(t, 1) - (0.5 - Math.atan(t) / Math.PI))).toBeLessThan(1e-13);
    }
  });

  it('agrees with the area under the curve, whole degrees of freedom or not', () => {
    for (const freedom of [4, 7.3, 14, 21.77, 28, 60.5, 333.3, 5000]) {
      for (const t of [-3, -0.4, 0.05, 0.9, 1.7, 2.4, 2.7, 4, 7]) {
        const wanted = studentAboveByArea(t, freedom);
        expect(Math.abs(studentAbove(t, freedom) - wanted)).toBeLessThan(1e-9);
      }
    }
  });

  it('the logarithm of the gamma function: factorials, and the root of pi at one half', () => {
    let factorial = 1;
    for (let n = 1; n <= 100; n++) {
      factorial *= n;
      expect(Math.abs(lnGamma(n + 1) - Math.log(factorial))).toBeLessThan(1e-12);
    }
    expect(lnGamma(0.5)).toBeCloseTo(Math.log(Math.PI) / 2, 13);
  });
});

describe('harmOfTenants', () => {
  const change = fc.integer({ min: -100, max: 150 }).map((n) => n / 100);

  it('draws the line at 0.01 where the area draws it', async () => {
    let worse = 0;
    // It answers a promise: not awaited, a failure would not belong to this test.
    await fc.assert(
      fc.property(
        fc.array(change, { minLength: 15, maxLength: 60 }),
        fc.array(change, { minLength: 15, maxLength: 60 }),
        fc.integer({ min: 0, max: 80 }),
        fc.constantFrom('more' as const, 'less' as const),
        (ofNew, ofOld, shift, better) => {
          const by = (better === 'more' ? -shift : shift) / 100;
          const changes = { new: ofNew.map((c) => c + by), old: ofOld };
          const chance =
            better === 'more'
              ? welchByArea(changes.new, changes.old)
              : welchByArea(changes.old, changes.new);
          const answer = harmOfTenants(changes, better);
          expect(answer).toEqual({ enough: true, worse: chance <= 0.01 });
          if (answer.worse) worse++;
        },
      ),
      { seed: 44107, numRuns: 300 },
    );
    expect(worse).toBeGreaterThan(50);
    expect(worse).toBeLessThan(250);
  });

  it('equal changes without spread are not worse by rounding', () => {
    const all = (n: number, y: number) => new Array<number>(n).fill(y);
    for (const y of [0.1, -0.3, 1 / 3, 0.7]) {
      for (const better of ['more', 'less'] as const) {
        const changes = { new: all(15, y), old: all(23, y) };
        expect(harmOfTenants(changes, better)).toEqual({ enough: true, worse: false });
      }
    }
    // The same change, worked out from other amounts: 0.1 and 0.10000000000000009.
    const changes = { new: all(15, (11 - 10) / 10), old: all(15, (1.1 - 1) / 1) };
    expect(harmOfTenants(changes, 'more')).toEqual({ enough: true, worse: false });
  });

  it('refuses a change that is not finite, as a `before` of zero makes it', () => {
    for (const wrong of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => harmOfTenants({ new: [wrong], old: [] }, 'more')).toThrow(TypeError);
      expect(() => harmOfTenants({ new: [], old: [0, wrong] }, 'less')).toThrow(TypeError);
    }
  });
});

describe('tenantsOnNew', () => {
  it('never falls from stage to stage and leaves 20 on the old version, from 134 to 5,000', () => {
    for (let total = 134; total <= 5000; total++) {
      const [one, two, three, four] = ([1, 2, 3, 4] as const).map((s) =>
        tenantsOnNew(s, total),
      ) as [number, number, number, number];
      const holds =
        one === 5 && one <= two && two <= three && three <= four && total - four >= 20 && two >= 20;
      if (!holds) expect.fail(`${total} tenants: ${one}, ${two}, ${three}, ${four}`);
    }
  });

  it('stays between 0 and all of them, and refuses what is no number of tenants', () => {
    for (let total = 0; total < 134; total++) {
      for (const stage of [1, 2, 3, 4] as const) {
        const onNew = tenantsOnNew(stage, total);
        expect(Number.isInteger(onNew) && onNew >= 0 && onNew <= total).toBe(true);
      }
    }
    for (const total of [-1, 134.5, Number.NaN]) {
      expect(() => tenantsOnNew(2, total)).toThrow(TypeError);
    }
  });
});
