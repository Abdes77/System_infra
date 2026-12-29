// The tests of the draw. `draw.test.ts` (happy-dom) and `draw.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { drawPoint } from '../src/draw.ts';
import { drawArm, type Stage, type VersionKey } from '../src/index.ts';
import { splitCheck } from './split-check.ts';

const A = '0190f200-0000-7000-8000-00000000ab01';
const B = '0190f200-0000-7000-8000-00000000ab02';
const P = 'user:0190f200-0000-7000-8000-000000000001';

/** Test id, stage, unit, point: computed by two separate programs. THEY MAY NEVER CHANGE. */
const POINTS = [
  [A, 1, P, 9801],
  [A, 2, P, 118],
  [A, 3, P, 9950],
  [B, 1, P, 3383],
  [A, 1, '1', 4819],
  [A, 1, '2', 3789],
  [A, 1, '', 773],
  [A, 1, 'visitor:Zoë-東京-🙂', 8326],
] as const;

const stage = (no: number, shares: Stage['shares']): Stage => ({
  no,
  from: '2026-01-01T00:00:00Z',
  shares,
});

export function registerDrawTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('drawArm', () => {
    it.each(POINTS)('draws %s:%i:%s at point %i', (id, no, unit, point) => {
      expect(drawPoint(id, no, unit)).toBe(point);
      const draw = (a: number) =>
        drawArm({ id, stages: [stage(no, { a, b: 10_000 - a })] }, unit, no);
      // `a` takes the points below its share: a border at the point leaves it to `b`.
      expect(draw(point)).toEqual({ version: 'b', stage: no, share: 10_000 - point });
      expect(draw(point + 1)).toEqual({ version: 'a', stage: no, share: point + 1 });
    });

    it('gives the versions their parts in the order a to d', () => {
      const point = 4819; // A:1:1
      const version = (a: number, b: number, c: number, d: number): VersionKey =>
        drawArm({ id: A, stages: [stage(1, { d, c, b, a })] }, '1').version;
      expect(version(4820, 1, 1, 5178)).toBe('a');
      expect(version(4819, 1, 1, 5179)).toBe('b');
      expect(version(4818, 1, 1, 5180)).toBe('c');
      expect(version(4817, 1, 1, 5181)).toBe('d');
      expect(version(point, 0, 0, 10_000 - point)).toBe('d');
      expect(version(point, 0, 1, 9999 - point)).toBe('c');
    });

    it('takes the newest stage without a number, and the named one with it', () => {
      const stages = [
        stage(2, { a: 0, b: 10_000 }),
        stage(3, { a: 10_000 }),
        stage(1, { a: 5000, b: 5000 }),
      ];
      expect(drawArm({ id: A, stages }, P)).toEqual({ version: 'a', stage: 3, share: 10_000 });
      expect(drawArm({ id: A, stages }, P, 2)).toEqual({ version: 'b', stage: 2, share: 10_000 });
      expect(drawArm({ id: A, stages }, P, 1)).toEqual({ version: 'b', stage: 1, share: 5000 });
    });

    it.each([0, 4, -1, 1.5, Number.NaN])('throws a RangeError for stage %s', (no) => {
      expect(() => drawArm({ id: A, stages: [stage(1, { a: 10_000 })] }, P, no)).toThrow(
        RangeError,
      );
    });

    it('throws a RangeError without a stage, and for shares below the point', () => {
      expect(() => drawArm({ id: A, stages: [] }, P)).toThrow(RangeError);
      expect(() => drawArm({ id: A, stages: [stage(1, { a: 9801 })] }, P)).toThrow(RangeError);
    });

    it('splits as the shares say and draws each stage anew (a sample of the slow check)', () => {
      const found = splitCheck(40, 2000, 4301);
      expect(found.badSplits).toBeLessThanOrEqual(1);
      expect(found.badPairs).toBeLessThanOrEqual(1);
    });
  });
}
