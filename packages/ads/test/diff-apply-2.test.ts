// @vitest-environment node
// Q41.108: applied twice, `planChanges` gives nothing. What is proven stands in `pairs.ts`.
import { describe, it, vi } from 'vitest';
import { expectWorth, provePairs } from './pairs.ts';

vi.mock('../src/change.ts', async (original) => {
  const { withKeptHashes } = await import('./kept-hashes.ts');
  return withKeptHashes(await original());
});

describe('planChanges, an old plan applied and disturbed, and a new plan', () => {
  const seen = new Map<string, number>();
  it.each([4, 5, 6, 7])('applying the changes leaves none (seed %i)', async (seed) => {
    await provePairs(seed, seen);
  });

  it('came past every reason and every problem', () => {
    expectWorth(seen);
  });
});
