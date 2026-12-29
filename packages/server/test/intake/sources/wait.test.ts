// nextWait (S6): every step, the hour, the 24 hours, the codes that stop at once, and the spread.
import { describe, expect, it } from 'vitest';
import { nextWait, type SourceErrorCode } from '../../../src/intake/sources/index.ts';

const FIRST = '2026-01-01T00:00:00.000Z';
const at = (seconds: number) => new Date(Date.parse(FIRST) + seconds * 1_000);

/** The wait is `step` with at most a tenth above, in whole seconds. */
function expectStep(answer: ReturnType<typeof nextWait>, step: number, code: SourceErrorCode) {
  expect(answer).toEqual({ again: true, code, afterSeconds: expect.any(Number) });
  const { afterSeconds } = answer as { afterSeconds: number };
  expect(Number.isInteger(afterSeconds)).toBe(true);
  expect(afterSeconds).toBeGreaterThanOrEqual(step);
  expect(afterSeconds).toBeLessThanOrEqual(step * 1.1);
}

describe('nextWait', () => {
  it.each([
    [1, 30],
    [2, 60],
    [3, 120],
    [4, 240],
    [5, 480],
    [6, 900],
    [7, 900],
    [50, 900],
  ])('waits after refusal %i for %i s', (tries, step) => {
    expectStep(nextWait('rate_limited', tries, FIRST, at(0)), step, 'rate_limited');
    expectStep(nextWait('rate_limited', tries, FIRST, at(3_599)), step, 'rate_limited');
    expectStep(nextWait('unavailable', tries, FIRST, at(3_599)), step, 'unavailable');
  });

  it('after one hour waits an hour, as quota_spent only for rate_limited', () => {
    for (const seconds of [3_600, 40_000, 86_399]) {
      expectStep(nextWait('rate_limited', 9, FIRST, at(seconds)), 3_600, 'quota_spent');
      expectStep(nextWait('unavailable', 1, FIRST, at(seconds)), 3_600, 'unavailable');
    }
  });

  it('stops after 24 hours', () => {
    for (const seconds of [86_400, 1_000_000]) {
      expect(nextWait('rate_limited', 30, FIRST, at(seconds))).toEqual({
        again: false,
        code: 'quota_spent',
      });
      expect(nextWait('unavailable', 30, FIRST, at(seconds))).toEqual({
        again: false,
        code: 'unavailable',
      });
    }
  });

  it.each([
    'signed_out',
    'not_allowed',
    'not_found',
    'quota_spent',
    'cursor_expired',
    'too_large',
    'bad_answer',
    'connection_off',
    'refused',
  ] as const)('stops at once for %s', (code) => {
    expect(nextWait(code, 1, FIRST, at(0))).toEqual({ again: false, code });
  });

  it('spreads the waits from the arguments alone, over the whole tenth and never outside', () => {
    const waits = new Set<number>();
    for (let ms = 0; ms < 2_000; ms += 1) {
      const first = new Date(Date.parse(FIRST) + ms).toISOString();
      const answer = nextWait('rate_limited', 6, first, new Date(first));
      expectStep(answer, 900, 'rate_limited');
      expect(nextWait('rate_limited', 6, first, new Date(first))).toEqual(answer);
      if (answer.again) waits.add(answer.afterSeconds);
    }
    expect(Math.min(...waits)).toBe(900);
    expect(Math.max(...waits)).toBe(990);
    expect(waits.size).toBeGreaterThan(80);
  });

  it('keeps the steps when the clock went back, and stops for a first time it cannot read', () => {
    expectStep(nextWait('rate_limited', 0, FIRST, at(-100)), 30, 'rate_limited');
    expect(nextWait('rate_limited', 1, 'never', at(0))).toEqual({
      again: false,
      code: 'rate_limited',
    });
  });
});
