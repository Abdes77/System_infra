// Input checks shared by all functions (spec Q41.203, point 1). Every refusal is a `TypeError` with
// the function name and the path of the first bad value, never the value itself.
import { dayNumber, isDay } from './day.ts';
import { DEFAULTS } from './defaults.ts';
import { compareText } from './number.ts';
import type { DayPoint } from './types.ts';

/** The largest amount or count of an input. */
export const LIMIT = 1_000_000_000_000;
/** The most rows of a series. */
export const MAX_ROWS = 4000;
/** The most items of a split. */
export const MAX_ITEMS = 1000;

const MAX_ID = 200;

export function fail(fn: string, path: string): never {
  throw new TypeError(`${fn}: ${path}`);
}

export function objectAt(fn: string, path: string, value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(fn, path);
  return value as Record<string, unknown>;
}

/** A finite number from `min` to `max`, both included. */
export function finiteAt(
  fn: string,
  path: string,
  value: unknown,
  min: number,
  max: number,
): number {
  if (typeof value !== 'number' || !(value >= min && value <= max) || !Number.isFinite(value)) {
    return fail(fn, path);
  }
  return value + 0; // -0 goes on as 0
}

/** A whole number from `min` to `max`, both included. */
export function wholeAt(
  fn: string,
  path: string,
  value: unknown,
  min: number,
  max: number,
): number {
  return Number.isInteger(value) ? finiteAt(fn, path, value, min, max) : fail(fn, path);
}

/** A finite number above `low` and below `high`. */
export function insideAt(
  fn: string,
  path: string,
  value: unknown,
  low: number,
  high: number,
): number {
  const checked = finiteAt(fn, path, value, low, high);
  return checked > low && checked < high ? checked : fail(fn, path);
}

export function dayAt(fn: string, path: string, value: unknown): string {
  return isDay(value) ? value : fail(fn, path);
}

export function idAt(fn: string, path: string, value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > MAX_ID) return fail(fn, path);
  return value;
}

/** A checked row; `n` is the day number of `day`. */
export interface CheckedDay extends DayPoint {
  n: number;
}

/** Checks the argument `series` and returns its rows as new objects, sorted by `day`. */
export function seriesAt(fn: string, value: unknown): CheckedDay[] {
  const series = objectAt(fn, 'series', value);
  idAt(fn, 'series.id', series.id);
  const days = series.days;
  if (!Array.isArray(days) || days.length > MAX_ROWS) return fail(fn, 'series.days');
  const seen = new Set<string>();
  const rows: CheckedDay[] = [];
  for (let i = 0; i < days.length; i += 1) {
    const at = `series.days[${i}]`;
    const row = objectAt(fn, at, days[i]);
    const day = dayAt(fn, `${at}.day`, row.day);
    if (seen.has(day)) return fail(fn, `${at}.day`);
    seen.add(day);
    rows.push({
      day,
      spendMinor: wholeAt(fn, `${at}.spendMinor`, row.spendMinor, 0, LIMIT),
      impressions: wholeAt(fn, `${at}.impressions`, row.impressions, 0, LIMIT),
      clicks: wholeAt(fn, `${at}.clicks`, row.clicks, 0, LIMIT),
      leads: finiteAt(fn, `${at}.leads`, row.leads, 0, LIMIT),
      customers: finiteAt(fn, `${at}.customers`, row.customers, 0, LIMIT),
      valueMinor: wholeAt(fn, `${at}.valueMinor`, row.valueMinor, 0, LIMIT),
      n: dayNumber(day),
    });
  }
  return rows.sort((a, b) => compareText(a.day, b.day));
}

/** The parameter set `p` of each function that has one. */
export interface Params {
  pacing: { under: number; over: number };
  waste: { alpha: number; tolerance: number; minSpendMinor: number };
  anomaly: { window: number; minPoints: number; threshold: number };
  fatigue: { recent: number; before: number; drop: number; minImpressions: number; z: number };
  compareRates: {
    minTries: number;
    minHits: number;
    minDays: number;
    maxDays: number;
    z: number;
    sameWithin: number;
  };
  splitBudget: { maxShift: number; customerWeight: number; weight: number; floor: number };
}

/** A member, its check and its two limits; a limit given as text is the value of that earlier member. */
type Range = readonly [
  name: string,
  check: typeof finiteAt,
  low: number | string,
  high: number | string,
];

/** The allowed ranges of Q41.202, in the order of the check. */
const RANGES: Readonly<Record<keyof Params, readonly Range[]>> = {
  pacing: [
    ['under', finiteAt, 0, 1],
    ['over', finiteAt, 1, 100],
  ],
  waste: [
    ['alpha', insideAt, 0, 1],
    ['tolerance', finiteAt, 0.5, 100],
    ['minSpendMinor', wholeAt, 0, LIMIT],
  ],
  anomaly: [
    ['window', wholeAt, 1, 400],
    ['minPoints', wholeAt, 1, 'window'],
    ['threshold', finiteAt, 0.1, 1000],
  ],
  fatigue: [
    ['recent', wholeAt, 1, 400],
    ['before', wholeAt, 1, 400],
    ['drop', finiteAt, 0, 1],
    ['minImpressions', wholeAt, 1, LIMIT],
    ['z', finiteAt, 0.1, 100],
  ],
  compareRates: [
    ['minTries', wholeAt, 1, LIMIT],
    ['minHits', wholeAt, 0, LIMIT],
    ['minDays', wholeAt, 0, 3650],
    ['maxDays', wholeAt, 'minDays', 3650],
    ['z', finiteAt, 0.1, 100],
    ['sameWithin', finiteAt, 0, 1],
  ],
  splitBudget: [
    ['maxShift', finiteAt, 0, 1],
    ['customerWeight', finiteAt, 0, 1000],
    ['weight', finiteAt, 0, LIMIT],
    ['floor', finiteAt, 0, 1],
  ],
};

/** The defaults of `fn` when `p` is absent, else `p` checked as a whole set, as a new object. */
export function paramsAt<F extends keyof Params>(fn: F, p: unknown): Readonly<Params[F]> {
  if (p === undefined) return DEFAULTS[fn] as unknown as Params[F];
  const given = objectAt(fn, 'p', p);
  const checked: Record<string, number> = {};
  const limit = (at: number | string) => (typeof at === 'number' ? at : (checked[at] as number));
  for (const [name, check, low, high] of RANGES[fn]) {
    // Only the set's own members count: an unknown one of its prototype would go unseen below.
    const value = Object.hasOwn(given, name) ? given[name] : undefined;
    checked[name] = check(fn, `p.${name}`, value, limit(low), limit(high));
  }
  const unknown = Object.keys(given)
    .filter((name) => !Object.hasOwn(checked, name))
    .sort(compareText)[0];
  if (unknown !== undefined) return fail(fn, `p.${unknown}`);
  return checked as unknown as Params[F];
}
