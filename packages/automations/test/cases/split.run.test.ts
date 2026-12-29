// @vitest-environment node
// Holds `splitLeast` against its lines of `numbers.json`.
import { describe, expect, it } from 'vitest';
import { splitLeast } from '../../src/index.ts';
import { numbersOf } from './load.ts';

const cases = numbersOf('splitLeast');

describe('splitLeast against the cases', () => {
  it('has cases', () => expect(cases.length).toBeGreaterThan(0));

  for (const c of cases) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      const { share, index } = c.in.args;
      if (c.out === 'throws') expect(() => splitLeast(share)).toThrow(TypeError);
      else expect(splitLeast(share)[index]).toEqual(c.out);
    });
  }
});
