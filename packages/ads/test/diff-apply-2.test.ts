// @vitest-environment node
// Q41.108: applied twice, `planChanges` gives nothing. What is proven stands in `pairs.ts`.
import { describe, it, vi } from 'vitest';
import { expectWorth, provePairs } from './pairs.ts';

vi.mock('../src/change.ts', async (original) => {
  const { withKeptHashes } = await import('./kept-hashes.ts');
  return withKeptHashes(await original());
});

// each of the two groups comes past everything by itself
describe.each([[[4, 5, 6, 7]], [[8, 9, 10]]])(
  'planChanges, an old plan applied and disturbed, and a new plan, seeds %j',
  (seeds) => {
    const seen = new Map<string, number>();
    it.each(seeds)('applying the changes leaves none (seed %i)', async (seed) => {
      await provePairs(seed, seen);
    });

    it('came past every reason and every problem', () => {
      expectWorth(seen);
    });
  },
);
