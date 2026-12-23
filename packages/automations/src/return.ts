// Not built: TSI0S06 writes the bodies.
import type { ReturnCause, ReturnFacts } from './contract.ts';
import { notBuilt } from './not-built.ts';

/** Section 5.4, a burst. `highest`: different failing units in the worst 10 minutes. Null below 7 days of history. */
export function burstLeast(
  highest: number,
  daysOfHistory: number,
  yesterday: number | null,
): number | null {
  return notBuilt('TSI0S06');
}

export function shouldReturn(
  facts: ReturnFacts,
): null | { cause: ReturnCause; code: string } | { stay: 'elsewhere' } {
  return notBuilt('TSI0S06');
}
