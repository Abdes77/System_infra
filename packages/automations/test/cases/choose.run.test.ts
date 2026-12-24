// @vitest-environment node
// Holds `drawOpen` and `choose` against `choose.json`.
import { describe, expect, it } from 'vitest';
import type { AutomationState, Content } from '../../src/index.ts';
import { choose, drawOpen } from '../../src/index.ts';
import { load } from './load.ts';

const { cases } = load('choose.json');

/** The content of version `number` in `state`. */
function contentOf(state: AutomationState | null, number: number): Content {
  const rows = [state?.inUse, state?.previous, state?.trial?.candidate, state?.trial?.against];
  const row = rows.find((r) => r?.number === number);
  if (!row) throw new Error(`the state has no version ${number}`);
  return row.content;
}

describe('drawOpen and choose against the cases', () => {
  it('has cases', () => expect(cases.length).toBeGreaterThan(0));

  for (const c of cases) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      const { definition, state, input } = c.in;
      const { arm, ...withoutArm } = input;
      const { drawOpen: open, content, ...rest } = c.out;
      expect({
        drawOpen: drawOpen(state, withoutArm),
        choice: choose(definition, state, { ...withoutArm, arm }),
      }).toEqual({
        drawOpen: open,
        choice: {
          ...rest,
          content:
            content === 'base' ? definition.base : contentOf(state ?? input.remembered, content),
        },
      });
    });
  }
});
