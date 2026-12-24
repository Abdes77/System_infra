// @vitest-environment node
// The split check at full size (ERP_SLOW_TESTS=1): 2,000 tests with 20,000 units each. About 2 tests
// fail at 0.001 by chance; more than 10 mean the draw is not even.
import { expect, it } from 'vitest';
import { splitCheck } from './split-check.ts';

it('splits 2,000 tests of 20,000 units as their shares say, with independent stages', () => {
  const found = splitCheck(2000, 20_000, 43);
  console.info(`split check: ${JSON.stringify(found)} of 2,000 tests`);
  expect(found.badSplits).toBeLessThanOrEqual(10);
  expect(found.badPairs).toBeLessThanOrEqual(10);
}, 600_000);
