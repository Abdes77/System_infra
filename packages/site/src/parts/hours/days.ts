// The opening hours of a week, as a document has them and as a tenant changes them later.
import { z } from 'zod';
import { timeField } from '../../fields.ts';

export type Period = { from: string; to: string };
/** Monday first; a day without a period is closed. */
export type Days = Period[][];

const WEEK = 7;

/** Forwards, and each after the one before. `HH:MM` compares as text; `24:00` can only be an end. */
const isInOrder = (day: readonly Period[]): boolean =>
  day.every(({ from, to }, i) => from < to && (i === 0 || (day[i - 1] as Period).to <= from));

export const daysField = (): z.ZodType<Days> =>
  z
    .array(
      z
        .array(z.strictObject({ from: timeField(), to: timeField() }))
        .max(3)
        .refine(isInOrder, { message: 'bad_value' }),
    )
    .length(WEEK);

/** Days in a row with the same hours: the first and the last (0 is Monday), and how many. */
export type Run = { first: number; last: number; count: number };

/**
 * A week as runs, in the order of their first day. The week goes round: when Sunday and Monday are
 * alike they are in one run, which then stands last (`Saturday to Monday`).
 */
export function runsOf(days: Days): Run[] {
  const hours = days.map((day) => day.map(({ from, to }) => `${from}-${to}`).join());
  const starts = hours.flatMap((own, i) => (own === hours.at(i - 1) ? [] : [i]));
  if (starts.length === 0) return [{ first: 0, last: WEEK - 1, count: WEEK }];
  return starts.map((first, n) => {
    const next = starts[n + 1] ?? (starts[0] as number) + WEEK;
    return { first, last: (next - 1) % WEEK, count: next - first };
  });
}
