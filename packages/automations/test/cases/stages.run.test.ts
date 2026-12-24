// @vitest-environment node
// Holds `nextStep` against `next.json`, and `stageMost` against its lines of `numbers.json`.
import { describe, expect, it } from 'vitest';
import { nextStep, stageMost } from '../../src/index.ts';
import { load, numbersOf } from './load.ts';

const { cases } = load('next.json');
const most = numbersOf('stageMost');

describe('nextStep and stageMost against the cases', () => {
  it('has cases for each function', () => {
    expect(cases.length).toBeGreaterThan(0);
    expect(most.length).toBeGreaterThan(0);
  });

  for (const c of cases) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      if (c.out === 'throws') expect(() => nextStep(c.in)).toThrow(TypeError);
      else expect(nextStep(c.in)).toEqual(c.out);
    });
  }

  for (const c of most) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      const call = () => stageMost(c.in.args.early, c.in.args.before);
      if (c.out === 'throws') expect(call).toThrow(TypeError);
      else expect(call()).toEqual(c.out);
    });
  }
});
