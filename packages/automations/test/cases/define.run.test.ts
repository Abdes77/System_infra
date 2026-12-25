// @vitest-environment node
// Holds `defineAutomation` against `definitions.json`.
import { describe, expect, it } from 'vitest';
import { defineAutomation } from '../../src/index.ts';
import { load } from './load.ts';

const { cases } = load('definitions.json');

/** The places in `value` that can still be changed: the object itself or anything inside it. */
function unfrozen(value: unknown, at: string): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const inside = Object.entries(value).flatMap(([key, member]) => unfrozen(member, `${at}.${key}`));
  return Object.isFrozen(value) ? inside : [at, ...inside];
}

/** The message of what `call` throws; undefined when it throws nothing. */
function thrown(call: () => unknown): string | undefined {
  try {
    call();
  } catch (error) {
    return error instanceof Error ? error.message : `no Error: ${String(error)}`;
  }
  return undefined;
}

describe('defineAutomation against the cases', () => {
  it('has cases', () => expect(cases.length).toBeGreaterThan(0));

  for (const c of cases) {
    it(`${c.id} · ${c.clause} · ${c.say}`, () => {
      if (c.out === 'ok') {
        const defined = defineAutomation(c.in);
        expect(defined).toEqual(c.in);
        expect(unfrozen(defined, 'definition')).toEqual([]);
        return;
      }
      const message = thrown(() => defineAutomation(c.in));
      expect(message).toBeDefined();
      expect(message).not.toMatch(/^(not built|no Error)/);
    });
  }
});
