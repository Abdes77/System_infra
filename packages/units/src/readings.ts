// Readings of the use of a unit, as decimal text. The signatures are final (TIP9S01); TIP9S03 writes the
// rules.
import { pending } from './pending.ts';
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

export function measureUnitFits(measure: UnitMeasure | null, unit: string | null): boolean {
  return pending('TIP9S03', measure, unit);
}

/** The value without needless zeros. `UnitRefusal`: `reading_invalid`. */
export function normaliseReading(value: string): string {
  return pending('TIP9S03', value);
}

/** Compares by value, not as text. */
export function compareReadings(a: string, b: string): -1 | 0 | 1 {
  return pending('TIP9S03', a, b);
}

/** A lower reading is accepted and marked. `UnitRefusal`: `reading_invalid`. */
export function judgeReading(last: Reading | null, next: Reading): ReadingJudged {
  return pending('TIP9S03', last, next);
}
