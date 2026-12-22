// The slow reference against the hand-worked table (spec Q16.7, KPI KV1): every fixed case of
// `plan-cases.ts` through `refPlanMove` / `refPlanReversal`, so the reference and the table check
// each other before the reference judges the code on the generated sequences.
import { describe, expect, it } from 'vitest';
import { PLAN_CASES } from './plan-cases.ts';
import { refPlanMove, refPlanReversal } from './reference.ts';

describe('the reference on the fixed plan cases', () => {
  for (const c of PLAN_CASES) {
    it(c.name, () => {
      const got = 'move' in c ? refPlanMove(c.move) : refPlanReversal(c.reversal);
      expect(got).toEqual(c.expected);
    });
  }
});
