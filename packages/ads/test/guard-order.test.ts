// @vitest-environment node
// The same input gives `guardChanges` the same bytes, whatever the order of the lists whose order says
// nothing, and is left alone (Q41.121).
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type GuardInput, type GuardVerdict, guardChanges } from '../src/guard.ts';
import { deepFreeze, guardInput, shuffled } from './guard-inputs.ts';

const textOf = (input: GuardInput): string => JSON.stringify(guardChanges(input));

const seeds = fc.integer({ min: 1, max: 1 << 30 });

describe('the same input', () => {
  it.each([1, 2, 3, 4])('gives the same bytes in any order: 500 inputs, seed %i', async (seed) => {
    const verdicts = new Set<string>();
    await fc.assert(
      fc.property(guardInput(), seeds, (input, order) => {
        const before = JSON.stringify(input);
        const text = textOf(deepFreeze(input));
        expect(JSON.stringify(input)).toBe(before);
        expect(textOf(shuffled(input, order))).toBe(text);
        for (const { verdict } of JSON.parse(text) as GuardVerdict[]) verdicts.add(verdict);
      }),
      { numRuns: 500, seed },
    );
    expect(verdicts.size).toBe(4);
  });
});
