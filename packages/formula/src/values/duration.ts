// Durations: a number of milliseconds as an exact decimal, possibly negative or fractional
// (docs/FORMULAS.md "Dates, date-times and durations", "Arithmetic"; design 4.3). Every
// duration produced is range checked (`overflow`). `DAYS(1)` is always 24 hours.
import type { Decimal } from '../types.ts';
import {
  add,
  checkRange,
  cmp,
  dec,
  div,
  isValueError,
  mul,
  neg,
  sub,
  type ValueError,
} from './decimal.ts';

export type Duration = { ms: Decimal };

export const MS_PER_MINUTE: Decimal = dec('60000');
export const MS_PER_HOUR: Decimal = dec('3600000');
export const MS_PER_DAY: Decimal = dec('86400000');

/** A duration of `ms` milliseconds; `overflow` when |ms| >= 10^30. */
export function duration(ms: Decimal): Duration | ValueError {
  const r = checkRange(ms);
  return isValueError(r) ? r : { ms: r };
}

/** duration `+` duration. */
export function addDuration(a: Duration, b: Duration): Duration | ValueError {
  return duration(add(a.ms, b.ms));
}

/** duration `-` duration. */
export function subDuration(a: Duration, b: Duration): Duration | ValueError {
  return duration(sub(a.ms, b.ms));
}

/** duration `*` number and number `*` duration: exact. */
export function mulDuration(d: Duration, n: Decimal): Duration | ValueError {
  return duration(mul(d.ms, n));
}

/** duration `/` number: 20 places; `div_zero`. */
export function divDuration(d: Duration, n: Decimal): Duration | ValueError {
  const q = div(d.ms, n);
  return isValueError(q) ? q : duration(q);
}

/** unary `-`. */
export function negDuration(d: Duration): Duration {
  return { ms: neg(d.ms) };
}

/** Durations compare by length. */
export function cmpDuration(a: Duration, b: Duration): -1 | 0 | 1 {
  return cmp(a.ms, b.ms);
}

/** `DAYS(n)`: `n` days of 24 hours. */
export function fromDays(n: Decimal): Duration | ValueError {
  return duration(mul(n, MS_PER_DAY));
}

/** `HOURS(n)`. */
export function fromHours(n: Decimal): Duration | ValueError {
  return duration(mul(n, MS_PER_HOUR));
}

/** `MINUTES(n)`. */
export function fromMinutes(n: Decimal): Duration | ValueError {
  return duration(mul(n, MS_PER_MINUTE));
}

function per(d: Duration, unit: Decimal): Decimal | ValueError {
  const q = div(d.ms, unit);
  return isValueError(q) ? q : checkRange(q);
}

/** `DAYS(duration)`: the days it spans, exact division to 20 places. */
export function toDays(d: Duration): Decimal | ValueError {
  return per(d, MS_PER_DAY);
}

/** `HOURS(duration)`. */
export function toHours(d: Duration): Decimal | ValueError {
  return per(d, MS_PER_HOUR);
}

/** `MINUTES(duration)`. */
export function toMinutes(d: Duration): Decimal | ValueError {
  return per(d, MS_PER_MINUTE);
}
