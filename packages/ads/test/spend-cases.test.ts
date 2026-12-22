// @vitest-environment node
// The fixed cases of Q41.115 against a reference written from the spec (test/reference/spend.ts): the
// cases were worked out by hand first, so two readings of the rules agree before `src` computes anything.
import { describe, expect, it } from 'vitest';
import { referenceItemAfter, referenceWorstCase } from './reference/spend.ts';
import {
  itemCases,
  NEEDS_END_RANGE,
  runItemAfter,
  runMonths,
  runWorstCase,
  spendCases,
} from './run/spend.ts';

describe('the reference', () => {
  runMonths(referenceWorstCase);
  runWorstCase(referenceWorstCase);
  runItemAfter(referenceItemAfter);
});

describe('the cases themselves', () => {
  it('have names of their own', () => {
    for (const cases of [spendCases, itemCases]) {
      expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
    }
  });

  it('are kept from the runner of the two months only when an end day is missing', () => {
    const left = spendCases.filter((c) => c.tags.includes(NEEDS_END_RANGE));
    expect(left.length).toBeGreaterThan(0);
    for (const { input, expected } of left) {
      expect(Object.values(expected)).toContain(null);
      expect(input.accounts.some((a) => a.items.some((i) => i.endDay === null))).toBe(true);
    }
  });
});
