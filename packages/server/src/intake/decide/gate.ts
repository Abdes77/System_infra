// Whether a run of changes may write unseen (docs/design/part-40-changes.md D13, corrected by the
// design review). A fault of the vendor often looks like "everything is empty now": such a run is
// stopped before anything is written, and a person looks at it first.
import type { GateAnswer, GateCounts, GateFacts, GateObjectCounts, GateReason } from './types.ts';

/**
 * The numbers of D13. A share is the whole number it is compared with: more than one in `oneIn`.
 * `openHolds` is also the number TIMPD2 reads when `load.start` refuses with `too_many_questions`.
 */
export const GATE_LIMITS = Object.freeze({
  updates: Object.freeze({ over: 200, oneIn: 4 }),
  cleared: Object.freeze({ over: 50, oneIn: 10 }),
  mostCleared: Object.freeze({ atLeast: 10, oneIn: 2 }),
  creates: Object.freeze({ over: 500, oneIn: 4 }),
  problems: Object.freeze({ over: 50, oneIn: 5 }),
  openHolds: 20_000,
});

/**
 * Judges the counts of one run. Each reason comes once, in the order of `GateReason`.
 *
 * - A share alone never stops a run: it must also pass a number (`over`), so a small workspace,
 *   where a few records are a large share, is not stopped by it.
 * - The exception: emptied values from `mostCleared.atLeast` on that are more than half of all
 *   values to write do stop it, because a small workspace would otherwise have no limit for them.
 * - Emptied values and problems are judged per object and for the run (all objects added up),
 *   because one large healthy object would hide a small one that is suddenly empty, and several
 *   objects may each stay just under a limit. Updates and new records are tied to the links of
 *   their object and are judged per object only.
 * - The counts may cover the last 24 hours together with the run, so that hourly runs cannot each
 *   stay just under the limits; that is the caller's choice.
 * - A count that is not a whole number from 0 on is a `RangeError`: the caller's mistake. Every
 *   comparison with `NaN` is false and a negative count lowers the sum, so such a run would go.
 * - It judges counts only. `plan_changed`, `needs_new` and `quota_exceeded` are asked by the job
 *   (TIMPD; contract C7.6).
 */
export function judgeRun({ objects }: GateCounts, { openHolds }: GateFacts): GateAnswer {
  for (const object of objects) for (const count of COUNTS) mustBeCount(count, object[count]);
  mustBeCount('openHolds', openHolds);
  const total = addedUp(objects);
  // In the order of `GateReason`: the reasons come out in the order of these lines.
  const holds: Record<GateReason, boolean> = {
    many_updates: objects.some((o) => over(o.updates, o.links, GATE_LIMITS.updates)),
    many_cleared: objects.some(manyCleared) || manyCleared(total),
    many_new: objects.some((o) => over(o.creates, o.links, GATE_LIMITS.creates)),
    many_problems: objects.some(manyProblems) || manyProblems(total),
    many_questions: openHolds > GATE_LIMITS.openHolds,
  };
  const reasons = (Object.keys(holds) as GateReason[]).filter((reason) => holds[reason]);
  return reasons.length === 0 ? { go: true } : { go: false, reasons };
}

const COUNTS = ['links', 'updates', 'creates', 'values', 'cleared', 'rows', 'problems'] as const;

function mustBeCount(name: string, count: number): void {
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError(`${name} is ${count}`);
}

/** More than the number and more than the share, compared in whole numbers. */
function over(part: number, whole: number, limit: { over: number; oneIn: number }): boolean {
  return part > limit.over && part * limit.oneIn > whole;
}

type Cleared = Pick<GateObjectCounts, 'cleared' | 'values'>;
type Problems = Pick<GateObjectCounts, 'problems' | 'rows'>;

function manyCleared({ cleared, values }: Cleared): boolean {
  const { atLeast, oneIn } = GATE_LIMITS.mostCleared;
  return (
    over(cleared, values, GATE_LIMITS.cleared) || (cleared >= atLeast && cleared * oneIn > values)
  );
}

function manyProblems({ problems, rows }: Problems): boolean {
  return over(problems, rows, GATE_LIMITS.problems);
}

/** The counts that are judged for the run too, added up over its objects. */
function addedUp(objects: readonly GateObjectCounts[]): Cleared & Problems {
  const total = { cleared: 0, values: 0, problems: 0, rows: 0 };
  for (const o of objects) {
    total.cleared += o.cleared;
    total.values += o.values;
    total.problems += o.problems;
    total.rows += o.rows;
  }
  return total;
}
