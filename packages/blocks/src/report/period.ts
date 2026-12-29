// The period of a parameter bar: which choice two dates are today, whether a typed date is whole,
// and a period in words. The dates themselves are those of `@erp/print/report/periods`, which the
// start of a page and the file read too. Loaded only with a bar that is drawn.
import { dayIn, dayMs, periodOf } from '@erp/print/report/periods';
import { REPORT_PERIODS, type ReportPeriod } from '@erp/print/report/settings';
import { formatDate } from '../fields/format.ts';
import { reportTimeZone } from './context.ts';

/** Two dates `YYYY-MM-DD`, both inclusive; null: open on that side. */
export interface Period {
  from: string | null;
  to: string | null;
}

export const ALL_TIME: Period = { from: null, to: null };

/** The day it is now where the browser is, as the start of the page reads it. */
export const today = (): string => dayIn(new Date().toISOString(), reportTimeZone());

/** The dates of a chosen period today; "All time" (`none`) has none. */
export const datesOf = (period: ReportPeriod): Period => periodOf(period, today()) ?? ALL_TIME;

/**
 * The choice the two dates are today, else `own`. On some days two choices have the same dates (on
 * 31 December the last 12 months are this year): the first of `prefer` that fits goes first.
 */
export function choiceOf(
  { from, to }: Period,
  prefer: readonly (ReportPeriod | null)[],
): ReportPeriod | 'own' {
  const fits = (period: ReportPeriod | null): period is ReportPeriod => {
    if (period === null) return false;
    const dates = datesOf(period);
    return dates.from === from && dates.to === to;
  };
  return [...prefer, ...REPORT_PERIODS].find(fits) ?? 'own';
}

/** The date a variable holds; anything that is no real date counts as none, as in the blocks. */
export const dateIn = (value: unknown): string | null =>
  dayMs(value) === null ? null : (value as string);

/**
 * Whether a date field holds a date to the end. While a year is typed the browser gives the years
 * 0002, 0020 and 0202 on the way to 2026: a year before 1000 is not finished.
 */
export const isWhole = (text: string): boolean => dayMs(text) !== null && text >= '1000';

/** The period in words, for the sentence that says which one still applies. */
export function periodText(
  { from, to }: Period,
  lang: string,
  t: (key: string, vars?: Record<string, string>) => string,
): string {
  if (from === null && to === null) return t('reports:params.periods.none');
  if (from === null) return t('reports:params.until', { date: formatDate(to as string, lang) });
  if (to === null) return t('reports:params.since', { date: formatDate(from, lang) });
  try {
    const format = new Intl.DateTimeFormat(lang, { dateStyle: 'long', timeZone: 'UTC' });
    return format.formatRange(dayMs(from) as number, dayMs(to) as number);
  } catch {
    return `${from} – ${to}`;
  }
}
