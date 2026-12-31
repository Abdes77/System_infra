// The time the steps of one tick share (KTB 4: a platform tick ends within 2 seconds). Work that can wait goes
// on while the tick is young, and has a least share in every tick, so that no step starves behind another. What
// cannot wait (`closing`, due units) asks the budget alone, but its time counts into that of the tick too.
import { FLEET_STOP_MARGIN_MS } from '../fleet/budget.ts';
import type { PlatformTickStep } from './tick.ts';

type StepContext = Parameters<PlatformTickStep['run']>[0];

/** Work that can wait goes on for so long after the first question of the tick. */
export const TICK_MS = 1_400;

/** What was left of the budget when the first step of a tick asked. */
const atFirst = new WeakMap<StepContext, number>();

/** `ctx.left()`, and notes what was left when the first step of this tick asked: all steps of a tick get one `ctx`. */
export function leftOf(ctx: StepContext): number {
  const left = ctx.left();
  if (!atFirst.has(ctx)) atFirst.set(ctx, left);
  return left;
}

/**
 * Whether work that can wait goes on: the budget has its margin, and the tick has had less than `TICK_MS` since
 * that first question or this step less than `leastMs`. The time of the step begins with the first call, so that
 * one says no only when the budget is gone, and each tick does some of the work. Each call asks `ctx.left()`
 * exactly once.
 */
export function paced(ctx: StepContext, leastMs: number): () => boolean {
  let atStart: number | undefined;
  return () => {
    const left = leftOf(ctx);
    atStart ??= left;
    const tickMs = (atFirst.get(ctx) ?? left) - left;
    return left >= FLEET_STOP_MARGIN_MS && (tickMs < TICK_MS || atStart - left < leastMs);
  };
}
