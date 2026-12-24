// What staff can do with an upgrade in waves in its state, and whom each action touches. No React
// and no API: the container reads the names with this, the view draws the question from it.
import type { RolloutDetail, RolloutTargetEntry } from '@erp/api-contract-admin';
import type { Customer } from './take-back';

export type Action = 'start' | 'pause' | 'resume' | 'cancel';

/** From whom an upgrade is taken back. */
export type Whom =
  | { from: 'all' }
  | { from: 'wave'; wave: number }
  | { from: 'chosen'; customers: readonly Customer[] };

export type Question = { action: Action } | { action: 'takeBack'; whom: Whom };

const ACTIONS: Record<RolloutDetail['state'], readonly Action[]> = {
  planning: ['cancel'],
  ready: ['start', 'cancel'],
  running: ['pause', 'cancel'],
  paused: ['resume', 'cancel'],
  empty: [],
  done: [],
  cancelled: [],
};

export const actionsOf = (rollout: RolloutDetail): readonly Action[] => ACTIONS[rollout.state];

/** Whether customers have the version and the server would take it back from them now. */
export const mayTakeBack = (rollout: RolloutDetail): boolean =>
  rollout.state !== 'running' && rollout.counts.applied > 0;

/** The customers a question is about, as `rollouts.targets` finds them; null: they are chosen. */
export function touchedFilter(
  question: Question,
): { state: RolloutTargetEntry['state']; wave?: number } | null {
  if (question.action !== 'takeBack') return { state: 'planned' };
  const { whom } = question;
  if (whom.from === 'chosen') return null;
  return whom.from === 'wave' ? { state: 'applied', wave: whom.wave } : { state: 'applied' };
}

/** How many customers a question is about. */
export function touchedCount(question: Question, rollout: RolloutDetail): number {
  if (question.action !== 'takeBack') return rollout.counts.planned;
  const { whom } = question;
  if (whom.from === 'chosen') return whom.customers.length;
  if (whom.from === 'all') return rollout.counts.applied;
  return rollout.waves.find((w) => w.wave === whom.wave)?.applied ?? 0;
}
