// @vitest-environment node
// Holds `harm` against its lines of `numbers.json`.
import { describe, expect, it } from 'vitest';
import { harm } from '../../src/index.ts';
import { numbersOf } from './load.ts';

const cases = numbersOf('harm');

/** `Object.is` first: two infinite numbers have no distance. */
const isNear = (a: number, b: number, near: number) => Object.is(a, b) || Math.abs(a - b) <= near;

describe('harm against the cases', () => {
  it('has cases', () => expect(cases.length).toBeGreaterThan(0));

  for (const c of cases) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      const { stages, p } = c.in.args;
      const { out, near = 0 } = c;
      if (out === 'throws') {
        expect(() => harm(stages, p)).toThrow(TypeError);
        return;
      }
      const answer = harm(stages, p);
      const seen = `${answer.harm} and ${answer.lower}, expected ${out.harm} and ${out.lower}`;
      expect(isNear(answer.harm, out.harm, near), seen).toBe(true);
      expect(isNear(answer.lower, out.lower, near), seen).toBe(true);
      // The two numbers are judged above; everything else must be equal.
      expect({ ...answer, harm: out.harm, lower: out.lower }).toEqual(out);
    });
  }
});
