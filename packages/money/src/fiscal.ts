// Fiscal years and local days (design part 14, section 4.1). Days are plain `YYYY-MM-DD` texts.
// Nothing here reads a clock or the time zone of the process: calendar arithmetic is done on the
// numbers, and a day in a zone comes from `Intl.DateTimeFormat` with that zone.

const DAY_FORM = /^(\d{4})-(\d{2})-(\d{2})$/;
const ZONE_FORM = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

function dayText(year: number, month: number, day: number): string {
  if (year < 1 || year > 9999) throw new RangeError(`year ${year} is outside 0001 to 9999`);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseDay(day: string): { year: number; month: number; date: number } {
  const match = typeof day === 'string' ? DAY_FORM.exec(day) : null;
  if (match === null) throw new RangeError(`not a day in the form YYYY-MM-DD: ${String(day)}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || date < 1 || date > daysInMonth(year, month)) {
    throw new RangeError(`not a real day: ${day}`);
  }
  return { year, month, date };
}

/**
 * The fiscal year containing `day` when years start on day 1 of `startMonth` (1 to 12). `label` is
 * the calendar year in which the fiscal year ends.
 */
export function fiscalYearOf(
  startMonth: number,
  day: string,
): { label: number; start: string; end: string } {
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw new RangeError(`start month must be an integer from 1 to 12: ${String(startMonth)}`);
  }
  const { year, month } = parseDay(day);
  const startYear = month >= startMonth ? year : year - 1;
  const endYear = startMonth === 1 ? startYear : startYear + 1;
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  return {
    label: endYear,
    start: dayText(startYear, startMonth, 1),
    end: dayText(endYear, endMonth, daysInMonth(endYear, endMonth)),
  };
}

/** True when `name` is a time zone name in IANA form that `Intl` accepts; offsets are refused. */
export function isTimeZone(name: unknown): boolean {
  if (typeof name !== 'string' || !ZONE_FORM.test(name)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The calendar day (`YYYY-MM-DD`) of `instant` in `timeZone`. */
export function localDay(instant: Date, timeZone: string): string {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) {
    throw new RangeError('instant is not a valid date');
  }
  if (!isTimeZone(timeZone)) throw new RangeError(`not a time zone: ${String(timeZone)}`);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    era: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const pick = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  if (pick('era') !== 'AD') throw new RangeError('the day is before the year 0001');
  return dayText(Number(pick('year')), Number(pick('month')), Number(pick('day')));
}
