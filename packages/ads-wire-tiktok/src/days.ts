// Days of an account (Q41.912). TikTok writes a moment as `YYYY-MM-DD HH:MM:SS` in UTC; the
// contract speaks of days in the account's own zone.
import { checkDay, refuse } from './refuse.ts';
import type { WireContext } from './wire.ts';

const DAY_MS = 86_400_000;
const UTC_TEXT = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})$/;

/** The day (YYYY-MM-DD) in `timeZone` at TikTok's moment, or null when either cannot be read. */
export function dayInZone(utcText: unknown, timeZone: string): string | null {
  if (typeof utcText !== 'string') return null;
  const [, day, time] = UTC_TEXT.exec(utcText) ?? [];
  const at = new Date(`${day}T${time}Z`);
  // A day past the end of its month either has no time or rolls into the next month.
  if (Number.isNaN(at.getTime()) || !at.toISOString().startsWith(`${day}T${time}`)) return null;
  return localText(at.getTime(), timeZone)?.slice(0, 10) ?? null;
}

const INSTANT = /^(\d{4}-\d\d-\d\d)T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/;

/** An ISO instant with its zone, in milliseconds; null for any other text or a day there is not. */
export function readInstant(text: string): number | null {
  const day = INSTANT.exec(text)?.[1];
  const start = new Date(`${day}T00:00:00Z`);
  // A day past the end of its month either has no time or rolls into the next month.
  if (Number.isNaN(start.getTime()) || start.toISOString().slice(0, 10) !== day) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : at;
}

/** What a clock in `timeZone` shows, as `YYYY-MM-DDTHH:MM:SS`, or null for an unknown zone. */
function localText(at: number, timeZone: string): string | null {
  // Without a zone `Intl` would take the zone of the machine.
  if (typeof timeZone !== 'string' || timeZone === '') return null;
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(at);
  } catch {
    return null; // a zone that `Intl` does not know
  }
  const part = (type: string) => parts.find((entry) => entry.type === type)?.value ?? '';
  const day = `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}`;
  return `${day}T${part('hour')}:${part('minute')}:${part('second')}`;
}

/** A moment as TikTok writes it, cut to the second. */
const utcText = (at: number): string => new Date(at).toISOString().slice(0, 19).replace('T', ' ');

/**
 * The moment when a clock in `timeZone` shows `time` on `day`. Where the clock is put back over
 * it, it comes twice: the earlier one. Where the clock is put forward over it, it never comes:
 * for the start the moment of the change, when the day begins; for the end as much before the
 * change, so that the end is never later than the day.
 */
function momentOf(day: string, time: '00:00:00' | '23:59:59', timeZone: string): number {
  const local = Date.parse(`${day}T${time}Z`);
  // How far the clock is ahead of UTC a day before and a day after: any change lies between.
  const [before, after] = [local - DAY_MS, local + DAY_MS].map((at) => {
    const text = localText(at, timeZone) ?? refuse('day_invalid', 'timeZone');
    return Date.parse(`${text}Z`) - at;
  }) as [number, number];
  const [early, late] = [local - Math.max(before, after), local - Math.min(before, after)];
  const comes = [early, late].find((at) => localText(at, timeZone) === `${day}T${time}`);
  return comes ?? (time === '00:00:00' ? late : early);
}

/** The first second of `day` in `timeZone`, as TikTok's UTC text. */
export function startOfDayUtc(day: string, timeZone: string, field = 'startDay'): string {
  return utcText(momentOf(checkDay(day, field), '00:00:00', timeZone));
}

/** The last second of `day` in `timeZone`, as TikTok's UTC text. */
export function endOfDayUtc(day: string, timeZone: string, field = 'endDay'): string {
  return utcText(momentOf(checkDay(day, field), '23:59:59', timeZone));
}

type Clock = Pick<WireContext, 'timeZone' | 'now'>;

/** The start of `startDay`, or `ctx.now` when that is later, as TikTok's UTC text. */
export function startTime(ctx: Clock, startDay: string): string {
  const start = startOfDayUtc(startDay, ctx.timeZone);
  const now = nowText(ctx.now);
  if (now > start) return now;
  return start;
}

function nowText(now: string): string {
  if (typeof now !== 'string' || !/^.{10}T([01]\d|2[0-3])(:[0-5]\d){2}(\.\d+)?Z$/.test(now)) {
    refuse('day_invalid', 'now');
  }
  return `${checkDay(now.slice(0, 10), 'now')} ${now.slice(11, 19)}`;
}

/** Both moments of a run. A run that would be over before it begins is refused. */
export function runTimes(
  ctx: Clock,
  startDay: string,
  endDay: string,
): { start: string; end: string } {
  const start = startTime(ctx, startDay);
  const end = endOfDayUtc(endDay, ctx.timeZone);
  // Both texts have one form, so they sort as the moments do.
  if (end <= start) refuse('day_invalid', 'endDay');
  return { start, end };
}
