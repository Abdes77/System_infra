// TS9BS07 (spec Q32.34): generated records, roles and totals, stored against live. The small run of
// `pnpm test`; `oracle.slow.test.ts` makes the 5,000 comparisons of TS9B-KT2 the same way.
import { expect, it } from 'vitest';
import { ANSWERED, COMPUTED, missingIn, runOracle, told } from './oracle-support.ts';
import { testTenants } from './support.ts';

const tenantDb = testTenants();

it('oracle: after writes, deletes and undeletes the stored answer is the live answer of the same caller, for every shape of role and form of question', async () => {
  // One world on each of the three generated types.
  const tally = await runOracle(tenantDb, {
    seeds: [71, 72, 73],
    records: 90,
    rounds: 2,
    questions: 110,
  });
  expect(tally.differences.length, told(tally)).toBe(0);
  // The questions are drawn from fixed seeds, so these floors do not move by chance.
  expect(tally.comparisons).toBeGreaterThanOrEqual(400);
  expect(missingIn(tally.stored, ANSWERED)).toEqual([]);
  expect(missingIn(tally.computed, COMPUTED)).toEqual([]);
  expect(tally.refused).toBeGreaterThan(20);
  expect(tally.notEmpty).toBeGreaterThan(tally.comparisons / 2);
  expect(tally.grouped).toBeGreaterThan(100);
  expect(tally.twoKeys).toBeGreaterThan(50);
  expect(tally.currencies).toBeGreaterThan(50);
}, 60_000);
