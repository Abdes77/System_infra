// When a scheduled import runs, in words. A schedule names a wall-clock time in its own time zone,
// so the words are made of that time and never of the browser's zone.
import type { ImportScheduleDefinition } from '@erp/api-contract';

export type Schedule = ImportScheduleDefinition['schedule'];
type Translate = (key: string, values: Record<string, string>) => string;

/** 1 Monday to 7 Sunday; 1 January 2024 was a Monday. */
export const weekdayName = (weekday: number, lang: string): string =>
  new Intl.DateTimeFormat(lang, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2024, 0, weekday)),
  );

/** A wall-clock time, `07:30`. */
export const clockTime = (hour: number, minute: number, lang: string): string =>
  new Intl.DateTimeFormat(lang, {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(2024, 0, 1, hour, minute)));

/** "Every Monday at 07:30, Europe/Stockholm". */
export function scheduleWords(schedule: Schedule, t: Translate, lang: string): string {
  const { every, minute, hour = 0, weekday = 1, monthDay = 1, timeZone: zone } = schedule;
  const number = new Intl.NumberFormat(lang);
  if (every === 'hour') return t('when.hour', { minute: number.format(minute), zone });
  const time = clockTime(hour, minute, lang);
  if (every === 'day') return t('when.day', { time, zone });
  if (every === 'week') return t('when.week', { day: weekdayName(weekday, lang), time, zone });
  return t('when.month', { day: number.format(monthDay), time, zone });
}

/** A moment as a date and time in `timeZone`; in UTC when the zone is not one. */
export function instantIn(iso: string, lang: string, timeZone: string): string {
  const format = (zone: string) =>
    new Intl.DateTimeFormat(lang, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: zone,
    }).format(new Date(iso));
  try {
    return format(timeZone);
  } catch (error) {
    // A stored zone that the browser does not know.
    if (!(error instanceof RangeError)) throw error;
    return `${format('UTC')} UTC`;
  }
}
