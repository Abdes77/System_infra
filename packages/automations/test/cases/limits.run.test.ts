// @vitest-environment node
// Holds `mayAct` against `acts.json`.
import { describe, expect, it } from 'vitest';
import { mayAct } from '../../src/index.ts';
import { load } from './load.ts';

const { cases } = load('acts.json');

describe('mayAct against the cases', () => {
  it('has cases', () => expect(cases.length).toBeGreaterThan(0));

  for (const c of cases) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      expect(mayAct(c.in.definition, c.in.limits, c.in.act)).toEqual(c.out);
    });
  }
});
