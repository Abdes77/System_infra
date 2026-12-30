// The opening hours as the form checks them, pure (no React): what the server would refuse, at the
// paths the server uses, and the order of the days in the reader's language.
import type { Refusal } from '../parts/error-text';

export const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const WORKDAYS: readonly Weekday[] = WEEKDAYS.slice(0, 5);

export const MAX_PERIODS = 4;
export const MAX_HOLIDAYS = 120;

export type Period = { open: string; close: string };
export type Holiday = { date: string; name: string; hours: Period[] };

/**
 * The problems of one day's periods, `path` being the list's own. The same two rules as the
 * server's (`settings.ts`), plus a time that was left empty. The server does not check the periods
 * of a holiday against each other; this does.
 */
export function periodProblems(periods: readonly Period[], path: string): Refusal[] {
  const problems: Refusal[] = [];
  let previousClose = '';
  periods.forEach(({ open, close }, i) => {
    for (const [end, time] of Object.entries({ open, close })) {
      if (time === '') problems.push({ code: 'time_missing', path: `${path}.${i}.${end}` });
    }
    if (open === '' || close === '') return;
    // "HH:MM" compares as text.
    if (close <= open) problems.push({ code: 'close_before_open', path: `${path}.${i}.close` });
    if (open < previousClose) problems.push({ code: 'overlap', path: `${path}.${i}.open` });
    if (close > previousClose) previousClose = close;
  });
  return problems;
}

/** The server's form of a date: a browser's date input also gives years of more than four digits. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function hoursProblems(
  weekly: Partial<Record<Weekday, readonly Period[]>>,
  holidays: readonly Holiday[],
): Refusal[] {
  return [
    ...WEEKDAYS.flatMap((day) => periodProblems(weekly[day] ?? [], `settings.hours.weekly.${day}`)),
    ...holidays.flatMap(({ date, hours }, i) => [
      ...(DATE.test(date)
        ? []
        : [
            {
              code: date === '' ? 'date_missing' : 'invalid_date',
              path: `settings.hours.holidays.${i}.date`,
            },
          ]),
      ...periodProblems(hours, `settings.hours.holidays.${i}.hours`),
    ]),
  ];
}

/** `Intl.Locale` with the week information of Intl Locale Info (not in the ES2023 types). */
type LocaleWithWeekInfo = Intl.Locale & {
  getWeekInfo?: () => { firstDay?: number };
  readonly weekInfo?: { firstDay?: number };
};

/**
 * The days in the order of the reader's language; from Monday where `Intl` cannot say. (The
 * calendar block knows the same, but `@erp/blocks` does not export it.)
 */
export function weekOrder(language: string): Weekday[] {
  let first = 1;
  try {
    const locale = new Intl.Locale(language) as LocaleWithWeekInfo;
    first = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1;
  } catch {
    // Not a language tag: Monday.
  }
  const at = first >= 1 && first <= 7 ? first - 1 : 0;
  return [...WEEKDAYS.slice(at), ...WEEKDAYS.slice(0, at)];
}
