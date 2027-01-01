// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GATE_LIMITS, judgeRun } from '../../../src/intake/decide/gate.ts';
import { gateSuite } from './suites/gate.ts';

gateSuite({ judgeRun });

describe('Q40.611 GATE_LIMITS', () => {
  it('holds the numbers of D13', () => {
    expect(GATE_LIMITS).toEqual({
      updates: { over: 200, oneIn: 4 },
      cleared: { over: 50, oneIn: 10 },
      mostCleared: { atLeast: 10, oneIn: 2 },
      creates: { over: 500, oneIn: 4 },
      problems: { over: 50, oneIn: 5 },
      openHolds: 20_000,
    });
  });

  it('cannot be changed at any depth', () => {
    expect(Object.isFrozen(GATE_LIMITS)).toBe(true);
    for (const limit of Object.values(GATE_LIMITS)) expect(Object.isFrozen(limit)).toBe(true);
  });
});
