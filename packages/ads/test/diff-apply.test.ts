// @vitest-environment node
// Q41.108: applied twice, `planChanges` gives nothing. What is proven stands in `pairs.ts`.
import { canonicalJson } from '@erp/workflow/canonical';
import * as fc from 'fast-check';
import { describe, expect, it, vi } from 'vitest';
import { checkPlan, type LiveObject, planChanges } from '../src/index.ts';
import { applyChanges } from './apply.ts';
import { expectWorth, pairs, provePairs } from './pairs.ts';
import { aContext, generatedPlan, liveOf } from './plans.ts';
import { expectEqual } from './same.ts';

vi.mock('../src/change.ts', async (original) => {
  const { withKeptHashes } = await import('./kept-hashes.ts');
  return withKeptHashes(await original());
});

describe('planChanges, an old plan applied and disturbed, and a new plan', () => {
  const seen = new Map<string, number>();
  it.each([1, 2, 3])('applying the changes leaves none (seed %i)', async (seed) => {
    await provePairs(seed, seen);
  });

  it('came past every reason and every problem', () => {
    expectWorth(seen);
  });

  it('takes plans that `checkPlan` accepts', async () => {
    const property = fc.property(pairs, ({ next }) => {
      const { problems } = checkPlan(next, aContext());
      expectEqual(
        problems.filter(({ severity }) => severity === 'error'),
        [],
      );
    });
    await fc.assert(property, { seed: 1, numRuns: 200 });
  });

  it('applies a plan to nothing as `liveOf` says that it runs', async () => {
    const plain = ({ kind, planKey, marker, status, dailyMinor, endDay }: LiveObject) =>
      canonicalJson({ kind, planKey, marker, status, dailyMinor, endDay });
    const endDays = Object.fromEntries(aContext().accounts.map(({ id }) => [id, '2027-02-14']));
    const property = fc.property(generatedPlan, (plan) => {
      const { changes } = planChanges({ planId: 'plan-1', version: 1, plan, live: [], endDays });
      const made = applyChanges([], changes);
      expect(made.map(plain).sort()).toEqual(liveOf(plan).map(plain).sort());
    });
    await fc.assert(property, { seed: 1, numRuns: 50 });
  });
});
