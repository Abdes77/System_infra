// Registers the tests of `pacing`: every case of its file, and what the cases cannot say.
// `pacing.test.ts` (happy-dom) and `pacing.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULTS, pacing } from '../src/index.ts';
import { CASES } from './cases/pacing.ts';
import { registerCases } from './cases-run.ts';

export function registerPacingTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('pacing', () => {
    registerCases(pacing, CASES, windowType);

    it('gives a new object that shares nothing with the input or the defaults', () => {
      const input = {
        limitMinor: 60000,
        spentMinor: 20000,
        dayOfMonth: 10,
        daysInMonth: 30,
        currentDailyMinor: 2000,
      };
      const p = { under: 0.85, over: 1.1 };
      const before = structuredClone({ input, p });
      const first = pacing(input, p);
      const second = pacing(input, p);
      expect(second).toStrictEqual(first);
      expect(second).not.toBe(first);
      expect(first).not.toBe(input);
      expect(Object.values(first).every((value) => typeof value !== 'object')).toBe(true);
      first.ratio = 9;
      expect({ input, p }).toStrictEqual(before);
      expect(pacing(input)).toStrictEqual(second);
      expect(DEFAULTS.pacing).toStrictEqual(p);
    });
  });
}
