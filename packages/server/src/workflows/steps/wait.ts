// The runner of `wait` (docs/design/part-08.md 2.31, 4.5 "Step runners"): the step waits until
// now + `hours`, or until the value of `until` (a date or a date-time formula evaluated as the
// principal; a date means 00:00 UTC of that day). The outcome `wait` makes `advanceRun` keep the
// step run `waiting` with `wake_at` and the `outbox_id` of a job queued for that time, which
// finishes the step when it runs. A time not after now finishes the step at once. An empty value
// of `until` waits for nothing either.
import type { Step } from '@erp/workflow';
import { RunFailure } from '../errors.ts';
import { defineStepRunner } from './registry.ts';

type WaitStep = Extract<Step, { type: 'wait' }>;

const HOUR_MS = 3_600_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The time a value of `until` names: a date is 00:00 UTC of that day; null for none. */
export function wakeTimeOf(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') throw new RunFailure('invalid_formula');
  const at = new Date(DATE.test(value) ? `${value}T00:00:00.000Z` : value);
  if (Number.isNaN(at.getTime())) throw new RunFailure('invalid_formula');
  return at;
}

defineStepRunner('wait', async (ctx) => {
  const step = ctx.step as WaitStep;
  const now = Date.now();
  let until: Date | null;
  if (step.until !== undefined) {
    until = wakeTimeOf(await ctx.evaluate(step.until.formula, 'value', 'date_or_datetime'));
  } else {
    until = new Date(now + (step.hours ?? 0) * HOUR_MS);
  }
  if (until === null || until.getTime() <= now) {
    return { kind: 'done', output: { waited: false } };
  }
  return { kind: 'wait', until };
});
