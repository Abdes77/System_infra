// The next run times of a schedule trigger (step T08DS02, docs/design/part-08.md 4.2a, Q8.41):
// `nextRunAt` applied repeatedly. No second schedule calculation. Browser-safe.
import { nextRunAt } from '../schedule.ts';
import type { Trigger } from '../types.ts';

/** The most run times asked for at once. */
const NEXT_RUNS_MAX = 20;

/**
 * The next `count` (1 to 20, default 5) run times strictly after `after`: each is `nextRunAt` of
 * the one before. Throws a `RangeError` for another `count`, and as `nextRunAt` does for an
 * invalid trigger or date.
 */
export function workflowScheduleNextRuns(
  trigger: Extract<Trigger, { kind: 'schedule' }>,
  after: Date,
  count = 5,
): Date[] {
  if (!Number.isInteger(count) || count < 1 || count > NEXT_RUNS_MAX) {
    throw new RangeError(`\`count\` must be a whole number from 1 to ${NEXT_RUNS_MAX}.`);
  }
  const runs: Date[] = [];
  let from = after;
  for (let i = 0; i < count; i++) {
    from = nextRunAt(trigger, from);
    runs.push(from);
  }
  return runs;
}
