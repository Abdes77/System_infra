// Months of the service credits (track T11C): strings `YYYY-MM`, always UTC.

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The month, or null when the value is not `YYYY-MM`. */
export function parseMonth(value: unknown): string | null {
  return typeof value === 'string' && MONTH.test(value) ? value : null;
}

/** 00:00 UTC of a day; years below 100 are kept as they are (Date.UTC would add 1900). */
function utcDay(year: number, index: number): Date {
  const d = new Date(0);
  d.setUTCFullYear(year, index, 1);
  return d;
}

function parts(month: string): { year: number; index: number } {
  if (!parseMonth(month)) throw new RangeError(`not a month: ${String(month)}`);
  return { year: Number(month.slice(0, 4)), index: Number(month.slice(5, 7)) - 1 };
}

/** 00:00 UTC of the month's first day. */
export function monthStart(month: string): Date {
  const { year, index } = parts(month);
  return utcDay(year, index);
}

/** The start of the next month (the end of this one, exclusive). */
export function monthEnd(month: string): Date {
  const { year, index } = parts(month);
  return utcDay(year, index + 1);
}

/** `YYYY-MM-01`, the value of the `month date` columns. */
export function monthDate(month: string): string {
  parts(month);
  return `${month}-01`;
}

/** The UTC month of a moment. */
export function monthOf(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** The month before. */
export function previousMonth(month: string): string {
  const { year, index } = parts(month);
  return monthOf(utcDay(year, index - 1));
}

/** True once `now` has reached the end of the month. */
export function isMonthOver(month: string, now: Date): boolean {
  return now.getTime() >= monthEnd(month).getTime();
}
