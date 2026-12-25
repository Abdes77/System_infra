// Days as text, `YYYY-MM-DD`. Days of one format compare as texts, so only their distance needs a calendar.
import { UnitRefusal } from './refusal.ts';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** The number of a day that exists, `null` for any other text. */
function dayNumber(text: string): number | null {
  const parts = DAY.exec(text);
  if (!parts) return null;
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  // `Date.UTC` reads the years 0 to 99 as 1900 to 1999. The calendar repeats after 400 years, so every year
  // is counted 400 later, which changes no distance. A day the month does not have runs over into the next.
  const at = Date.UTC(year + 400, month - 1, day);
  const same =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    at < (month === 12 ? Date.UTC(year + 401, 0, 1) : Date.UTC(year + 400, month, 1));
  return same ? at / MS_PER_DAY : null;
}

/** Whether `text` is a day that exists. */
export function isDay(text: string): boolean {
  return dayNumber(text) !== null;
}

/** Whole days from one day to the other. `UnitRefusal`: `day_invalid`. */
export function daysBetween(from: string, to: string): number {
  const start = dayNumber(from);
  const end = dayNumber(to);
  if (start === null || end === null) throw new UnitRefusal('day_invalid');
  return end - start;
}
