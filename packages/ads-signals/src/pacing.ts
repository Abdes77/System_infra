// Whether a month's spending is on course (spec Q41.205). Today is not one of the days left:
// `spentMinor` already holds today's spending.
import { fail, LIMIT, objectAt, paramsAt, wholeAt } from './check.ts';
import { addWhole, round6 } from './number.ts';
import type { Pacing, PacingInput } from './types.ts';

export function pacing(input: PacingInput, p?: { under: number; over: number }): Pacing {
  const fn = 'pacing';
  const given = objectAt(fn, 'input', input);
  const whole = (name: string, min: number, max: number) =>
    wholeAt(fn, `input.${name}`, given[name], min, max);
  const limit = whole('limitMinor', 0, LIMIT);
  const spent = whole('spentMinor', 0, LIMIT);
  const day = whole('dayOfMonth', 1, 31);
  const days = whole('daysInMonth', 28, 31);
  if (day > days) fail(fn, 'input.dayOfMonth');
  const daily = whole('currentDailyMinor', 0, LIMIT);
  const { under, over } = paramsAt(fn, p);

  const left = days - day;
  const expected = (limit * day) / days;
  // A limit of 0 never divides: the ratio is then spent + 1, so that it does not read `under`.
  const ratio = limit === 0 ? addWhole(fn, 'input.spentMinor', spent, 1) : round6(spent / expected);
  const room = Math.max(0, limit - spent);
  let state: Pacing['state'] = 'on_course';
  if (limit === 0) {
    if (spent > 0) state = 'over';
  } else if (ratio < round6(under)) {
    state = 'under';
  } else if (ratio > round6(over)) {
    state = 'over';
  }
  return {
    expectedMinor: round6(expected),
    ratio,
    projectedMinor: addWhole(fn, 'input.currentDailyMinor', spent, daily * left),
    dailyToFinishMinor: left === 0 ? 0 : (room - (room % left)) / left,
    state,
  };
}
