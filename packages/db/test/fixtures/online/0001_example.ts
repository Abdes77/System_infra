// The example online step: walks the numbers 0 to 999 in batches of 100 and saves where it
// stopped after each batch, so a step that stops halfway continues from its saved state. A
// real step copies this shape and does one batch of work per loop (for example, fills a new
// column for the next 1,000 rows).
import type { OnlineStep, OnlineStepContext } from '../../../src/contract.ts';

export const total = 1000;
export const batch = 100;

export const id = '0001_example';

export async function run(ctx: OnlineStepContext): Promise<void> {
  const state = (ctx.state ?? { next: 0, sum: 0 }) as { next: number; sum: number };
  let { next, sum } = state;
  while (next < total) {
    for (let i = next; i < Math.min(next + batch, total); i++) sum += i;
    next = Math.min(next + batch, total);
    await ctx.saveState({ next, sum });
  }
}

export const step: OnlineStep = { id, run };
