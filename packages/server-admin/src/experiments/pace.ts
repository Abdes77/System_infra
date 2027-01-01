// The time the steps of one tick share (KTB 4: a platform tick ends within 2 seconds). Work that can wait goes
// on while the tick is young, and has a least share in every tick, so that no step starves behind another. What
// cannot wait (`returns`, `closing`) asks the budget alone, but its time counts into that of the tick too. Due units
// end early in a tick (`endingAt`): the tests that wait longest come first in the next one. A step over tests that its time ends for goes on behind the last one it began (`goingOnAfter`), so that no
// test starves behind those that fail. What makes a piece of work slow is mostly the commit that waits for the disk:
// such a piece in the middle of a tick shortens what comes after it (`givesWay`), and a note that may be lost waits
// for no disk (`UNFLUSHED` in walk.ts).
import { FLEET_STOP_MARGIN_MS } from '../fleet/budget.ts';
import type { PlatformTickStep } from './tick.ts';

type StepContext = Parameters<PlatformTickStep['run']>[0];

/**
 * Work that can wait goes on for so long after the first question of the tick. The shares after it bring a full tick
 * to about 1.75 s, so a quarter is left for one commit that has to wait for a busy disk.
 */
export const TICK_MS = 1_350;

/** From then on the tick is late, because something in it was slow: the shares that give way are short. */
export const LATE_MS = 1_600;
/** A step whose part of the tick is not done goes on beyond its least share until then, and no longer. */
export const PART_UNTIL_MS = 1_750;
/** The least share of a step that gives way, in a tick that is late. */
const LATE_LEAST_MS = 15;

/** What was left of the budget when the first step of a tick asked. */
const atFirst = new WeakMap<StepContext, number>();

/** `ctx.left()`, and notes what was left when the first step of this tick asked: all steps of a tick get one `ctx`. */
export function leftOf(ctx: StepContext): number {
  const left = ctx.left();
  if (!atFirst.has(ctx)) atFirst.set(ctx, left);
  return left;
}

/**
 * `ctx` with `ms` less of the budget, which the steps after this one have at least. Its time stays that of the
 * tick: a mere copy would begin a tick of its own.
 */
export function leaving(ctx: StepContext, ms: number): StepContext {
  const own = { ...ctx, left: () => leftOf(ctx) - ms };
  const first = atFirst.get(ctx);
  if (first !== undefined) atFirst.set(own, first - ms);
  return own;
}

/**
 * `ctx` whose budget is gone once the tick has had `untilMs`, but not before it was asked `leastAsks` times: a step of
 * many short pieces ends then, and one of a few long ones has done some of them. What is left of the budget for the
 * piece that is running stays what it was.
 */
export function endingAt(ctx: StepContext, untilMs: number, leastAsks: number): StepContext {
  let asked = 0;
  const left = () => {
    const now = leftOf(ctx);
    asked += 1;
    const tickMs = (atFirst.get(ctx) ?? now) - now;
    return asked > leastAsks && tickMs >= untilMs ? 0 : now;
  };
  return { ...ctx, left };
}

/** `items`, which rise by `id`, beginning behind `after`: where the last tick stopped. */
export function goingOnAfter<T extends { id: string }>(items: readonly T[], after: unknown): T[] {
  const from = typeof after === 'string' ? items.findIndex(({ id }) => id > after) : 0;
  return from <= 0 ? [...items] : [...items.slice(from), ...items.slice(0, from)];
}

/** What a step may say of its least share. */
interface Share {
  /** It can wait longer than the others: in a tick that is late it is `LATE_LEAST_MS` at most. */
  givesWay?: boolean;
  /** While `isDue` says that its part of this tick is not done, it goes on until the tick has had `PART_UNTIL_MS`. */
  isDue?: () => boolean;
}

/**
 * Whether work that can wait goes on: the budget has its margin, and the tick has had less than `TICK_MS` since
 * that first question or this step less than `leastMs`. The time of the step begins with the first call, so that
 * one says no only when the budget is gone, and each tick does some of the work. Each call asks `ctx.left()`
 * exactly once.
 */
export function paced(
  ctx: StepContext,
  leastMs: number,
  { givesWay = false, isDue }: Share = {},
): () => boolean {
  let atStart: number | undefined;
  return () => {
    const left = leftOf(ctx);
    atStart ??= left;
    const tickMs = (atFirst.get(ctx) ?? left) - left;
    if (left < FLEET_STOP_MARGIN_MS) return false;
    if (tickMs < TICK_MS) return true;
    const isLate = givesWay && tickMs >= LATE_MS;
    const share = isLate ? Math.min(leastMs, LATE_LEAST_MS) : leastMs;
    return atStart - left < share || (tickMs < PART_UNTIL_MS && isDue?.() === true);
  };
}
