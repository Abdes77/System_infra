// How one target of a post may move, what state the post has because of its targets, and the two marks
// of a target that waits for a press (design 5 and 6). Who may make a move and when is not decided here.
import type { PostState, TargetMove, TargetState } from './states.ts';
import { msOf } from './time.ts';

/** Every arrow there is; a pair that is not here is no move. */
const ARROWS: Readonly<Record<TargetMove, { from: readonly TargetState[]; to: TargetState }>> = {
  prepare: { from: ['waiting'], to: 'preparing' },
  send: { from: ['preparing'], to: 'sending' },
  published: { from: ['sending'], to: 'published' },
  refused: { from: ['preparing', 'sending', 'unsure'], to: 'refused' },
  // From `unsure` only where a lost first step is made anew.
  not_sent: { from: ['sending', 'preparing', 'unsure'], to: 'waiting' },
  lost: { from: ['sending'], to: 'unsure' },
  // What was given up from `unsure` is still looked for.
  found: { from: ['unsure', 'given_up'], to: 'published' },
  again: { from: ['unsure'], to: 'waiting' },
  ask: { from: ['waiting'], to: 'needs_yes' },
  release: { from: ['needs_yes', 'held'], to: 'waiting' },
  // Never from `unsure`: a held target is given up without a look, and this one may be public.
  hold: { from: ['waiting', 'preparing', 'needs_yes'], to: 'held' },
  lapse: { from: ['needs_yes'], to: 'lapsed' },
  renew: { from: ['lapsed', 'refused'], to: 'waiting' },
  give_up: { from: ['held', 'unsure', 'waiting', 'needs_yes', 'preparing'], to: 'given_up' },
  remove: { from: ['published', 'remove_failed'], to: 'removing' },
  removed: { from: ['removing'], to: 'removed' },
  not_removed: { from: ['removing'], to: 'remove_failed' },
};

/** The state after `move`, or null when a target in `from` cannot make it. */
export function nextTarget(from: TargetState, move: TargetMove): TargetState | null {
  if (!Object.hasOwn(ARROWS, move)) return null;
  const arrow = ARROWS[move];
  return arrow.from.includes(from) ? arrow.to : null;
}

/** The state of a post from the states of its targets; their order says nothing. */
export function postState(
  targets: readonly TargetState[],
  when: 'now' | 'later' = 'now',
): PostState {
  const any = (...states: TargetState[]) => targets.some((target) => states.includes(target));
  if (targets.length === 0) return 'draft';
  if (any('removing')) return 'removing';
  if (any('preparing', 'sending', 'unsure')) return 'sending';
  if (any('removed', 'remove_failed')) {
    const left = any('published', 'remove_failed', 'waiting', 'needs_yes', 'held');
    return left ? 'partly_removed' : 'removed';
  }
  if (any('published')) {
    if (targets.every((target) => target === 'published')) return 'published';
    return any('waiting') ? 'sending' : 'partly';
  }
  if (any('waiting', 'needs_yes')) return when === 'later' ? 'planned' : 'ready';
  return any('held') ? 'held' : 'failed';
}

/** The hours after which a target that waits for a press is late, and after which it has lapsed. */
export const NEEDS_YES_HOURS = { late: 24, lapsed: 72 } as const;

/** The mark at `now` of a target that waits for a press since `since`, both UTC instants. */
export function needsYesMark(since: string, now: string): 'open' | 'late' | 'lapsed' {
  const hours = (msOf(now) - msOf(since)) / 3_600_000;
  if (hours >= NEEDS_YES_HOURS.lapsed) return 'lapsed';
  return hours >= NEEDS_YES_HOURS.late ? 'late' : 'open';
}
