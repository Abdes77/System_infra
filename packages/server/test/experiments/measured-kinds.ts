// Stand-in kinds of test whose results the engine measures: one per home, with the answers a test sets.
import type { Scope } from '@erp/experiments';
import { passGatesForTests } from '../../src/experiments/gates.ts';
import {
  defineTestKind,
  removeTestKindForTests,
  type TestKind,
  testKind,
} from '../../src/experiments/kinds.ts';
import { standIns } from './stand-in-kinds.ts';

/** What `measure` answers for a goal and a unit; undefined: the answer does not name the unit. */
export type MeasuredAnswer = (goal: string, unit: string) => number | null | undefined;

/** By unit, as `measure` is not told the test. The units of two tests need different names. */
const answers = new Map<string, MeasuredAnswer>();

/** What both kinds answer for these units from now on. A unit without an answer is not named. */
export function answerMeasured(units: Iterable<string>, answer: MeasuredAnswer): void {
  for (const unit of units) answers.set(unit, answer);
}

const measured = (scope: Scope): TestKind => ({
  ...standIns()[scope],
  key: `standin.${scope}.measured`,
  measure: async (_read, goal, units) => {
    const found = new Map<string, number | null>();
    for (const { unit } of units) {
      const value = answers.get(unit)?.(goal.key, unit);
      if (value !== undefined) found.set(unit, value);
    }
    return found;
  },
});

const platform = measured('platform');
const tenant = measured('tenant');

export function measuredKinds() {
  return { platform, tenant };
}

/** How many callers of this worker use the kinds now. */
let users = 0;

/** Defines both kinds and opens their gates; answers the undo. The last undo forgets the answers too. */
export function useMeasuredKinds(): () => void {
  const all = [platform, tenant];
  for (const kind of all) if (!testKind(kind.key)) defineTestKind(kind);
  const closers = all.map((kind) => passGatesForTests(kind.key));
  users += 1;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const close of closers) close();
    users -= 1;
    if (users > 0) return;
    answers.clear();
    for (const kind of all) removeTestKindForTests(kind.key);
  };
}
