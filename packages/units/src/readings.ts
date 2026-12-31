// Readings of the use of a unit, as decimal text. A value is read and compared as text: it never passes
// through a floating-point number (Q48.905).
import { UnitRefusal } from './refusal.ts';
import type { UnitMeasure } from './types.ts';

export const UNIT_MEASURES: readonly UnitMeasure[] = Object.freeze([
  'distance',
  'hours',
  'count',
] as const);

/** The words a measure may be counted in. They are keys: what people read comes from the catalog. */
export const MEASURE_UNITS: Readonly<Record<UnitMeasure, readonly string[]>> = Object.freeze({
  distance: Object.freeze(['km', 'mi']),
  hours: Object.freeze(['h']),
  count: Object.freeze([]),
});

/** `at` is an ISO time in UTC, `YYYY-MM-DDTHH:mm:ss.sssZ`. */
export type Reading = { value: string; at: string };
/** `last` is the reading to keep on the unit. */
export type ReadingJudged = {
  accepted: true;
  lowerThanLast: boolean;
  value: string;
  last: Reading;
};

/** Digits, optionally a point and digits: no sign, comma, exponent or group sign. */
const VALUE = /^(\d+)(?:\.(\d+))?$/;
/** The ranges of month, day, hour, minute and second; whether a month has the day is not asked. */
const TIME =
  /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;
const WHOLE_DIGITS = 12;
const DECIMAL_DIGITS = 6;

/** Whether a class may count `measure` in `unit`. */
export function measureUnitFits(measure: UnitMeasure | null, unit: string | null): boolean {
  if (measure === null || MEASURE_UNITS[measure].length === 0) return unit === null;
  return unit !== null && MEASURE_UNITS[measure].includes(unit);
}

/** The value without needless zeros. `UnitRefusal`: `reading_invalid`. */
export function normaliseReading(value: string): string {
  const match = VALUE.exec(value.trim());
  if (!match) throw new UnitRefusal('reading_invalid');
  const whole = (match[1] as string).replace(/^0+(?=\d)/, '');
  const written = match[2] ?? '';
  // A loop: the pattern `0+$` takes quadratic time on a long run of zeros.
  let end = written.length;
  while (end > 0 && written[end - 1] === '0') end--;
  if (whole.length > WHOLE_DIGITS || end > DECIMAL_DIGITS) {
    throw new UnitRefusal('reading_invalid');
  }
  return end === 0 ? whole : `${whole}.${written.slice(0, end)}`;
}

/** Compares by value, not as text. `UnitRefusal`: `reading_invalid`. */
export function compareReadings(a: string, b: string): -1 | 0 | 1 {
  const [wholeA = '', decimalsA = ''] = normaliseReading(a).split('.');
  const [wholeB = '', decimalsB = ''] = normaliseReading(b).split('.');
  // Without needless zeros, the longer whole part is the larger one, and decimals order as text.
  if (wholeA.length !== wholeB.length) return wholeA.length < wholeB.length ? -1 : 1;
  if (wholeA !== wholeB) return wholeA < wholeB ? -1 : 1;
  if (decimalsA !== decimalsB) return decimalsA < decimalsB ? -1 : 1;
  return 0;
}

/** A time in any other form is refused, so that two times compare as text. */
function requireTime(at: string): void {
  if (!TIME.test(at)) throw new UnitRefusal('reading_invalid');
}

/**
 * A lower reading is accepted and marked. It does not become the last one, and one that comes in late does
 * not either; values of different measures are never compared, so a caller then passes `last: null`.
 * `UnitRefusal`: `reading_invalid`.
 */
export function judgeReading(last: Reading | null, next: Reading): ReadingJudged {
  const value = normaliseReading(next.value);
  requireTime(next.at);
  const taken = { value, at: next.at };
  if (last === null) return { accepted: true, lowerThanLast: false, value, last: taken };
  requireTime(last.at);
  const lowerThanLast = compareReadings(value, last.value) < 0;
  const keep = !lowerThanLast && next.at >= last.at ? taken : last;
  return { accepted: true, lowerThanLast, value, last: keep };
}
