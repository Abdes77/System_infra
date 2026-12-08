// Which rate applies on a day (design part 14, D8) and when it is stale. Pure: no clock, no I/O.
import type { Rate } from './rates.ts';

/** One rate the caller found for the pair; `day` is `YYYY-MM-DD` and days compare as text. */
export interface RateCandidate {
  rate: Rate;
  day: string;
  source: 'manual' | 'ecb';
  reversed: boolean;
}

/** Order of two candidates of the same day: negative when `a` is the better one. */
function rank(a: RateCandidate, b: RateCandidate): number {
  if (a.source !== b.source) {
    return a.source === 'manual' ? -1 : 1;
  }
  if (a.reversed !== b.reversed) {
    return a.reversed ? 1 : -1;
  }
  return 0;
}

/**
 * The candidate with the latest `day` not after `day`; on the same day a manual one wins over an
 * `ecb` one, then a direct one over a reversed one; when still equal the earlier one in the array
 * wins. Returns the candidate object itself, or `null` when none is left. The array is not changed.
 */
export function pickRate(candidates: readonly RateCandidate[], day: string): RateCandidate | null {
  let best: RateCandidate | null = null;
  for (const candidate of candidates) {
    if (candidate.day > day) {
      continue;
    }
    if (best === null || candidate.day > best.day) {
      best = candidate;
    } else if (candidate.day === best.day && rank(candidate, best) < 0) {
      best = candidate;
    }
  }
  return best;
}

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
const STALE_AFTER_DAYS = 7;

/** Milliseconds of 00:00 UTC of a `YYYY-MM-DD` day; `RangeError` for anything else. */
function utcMidnight(day: string): number {
  const match = DAY_PATTERN.exec(day);
  if (match === null) {
    throw new RangeError('the day is not YYYY-MM-DD');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  // `Date.UTC` reads years 0 to 99 as 1900 to 1999; `setUTCFullYear` takes the year as written.
  const check = new Date(0);
  check.setUTCFullYear(year, month - 1, date);
  const time = check.getTime();
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== date
  ) {
    throw new RangeError('the day does not exist');
  }
  return time;
}

/** True when `rateDay` is more than 7 calendar days before `askedDay` (UTC dates). */
export function isStale(rateDay: string, askedDay: string): boolean {
  return utcMidnight(askedDay) - utcMidnight(rateDay) > STALE_AFTER_DAYS * MS_PER_DAY;
}
