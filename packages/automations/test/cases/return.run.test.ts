// @vitest-environment node
// Holds `shouldReturn` against `return.json`, and `burstLeast` against its lines of `numbers.json`.
import { describe, expect, it } from 'vitest';
import { burstLeast, shouldReturn } from '../../src/index.ts';
import { load, numbersOf } from './load.ts';

const { cases } = load('return.json');
const least = numbersOf('burstLeast');

describe('shouldReturn and burstLeast against the cases', () => {
  it('has cases for each function', () => {
    expect(cases.length).toBeGreaterThan(0);
    expect(least.length).toBeGreaterThan(0);
  });

  for (const c of cases) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      expect(shouldReturn(c.in)).toEqual(c.out);
    });
  }

  for (const c of least) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      const { highest, daysOfHistory, yesterday } = c.in.args;
      const call = () => burstLeast(highest, daysOfHistory, yesterday);
      if (c.out === 'throws') expect(call).toThrow(TypeError);
      else expect(call()).toEqual(c.out);
    });
  }
});
