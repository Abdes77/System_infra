// `nextRunAt` (docs/design/part-08.md 4.2a): the next firing of a schedule trigger as a UTC
// instant. Browser-safe: `Intl.DateTimeFormat` only, one cached formatter per zone, no Node API.
//
// Rules (docs/DECISIONS.md, T08BS06):
// - `hour` fires at every instant whose local minute is `minute`; across a change of clocks
//   nothing is moved or merged (the skipped hour has no firing, the repeated hour fires twice).
// - `day`, `week`, `month` fire once per matching local date: a wall time that exists once at
//   that instant, a repeated one at its first instant, a skipped one at the transition instant
//   (the first valid local minute after the gap).
// - The result is the earliest firing strictly after `after`, seconds and milliseconds zero.
// Assumption: two changes of a zone's offset are never closer than two days (true of every zone
// in the time-zone data since 2012).
import { scheduleTrigger } from './schema.ts';
import type { Trigger } from './types.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (f === undefined) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** The local wall time of an instant, written as if it were UTC (milliseconds since the epoch). */
function wallOf(zone: string, ms: number): number {
  const p: Record<string, number> = {};
  for (const part of formatter(zone).formatToParts(ms)) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  return Date.UTC(
    p.year ?? 0,
    (p.month ?? 1) - 1,
    p.day ?? 1,
    p.hour ?? 0,
    p.minute ?? 0,
    p.second ?? 0,
  );
}

/** The zone's offset from UTC at an instant, in milliseconds. */
function offsetAt(zone: string, ms: number): number {
  return wallOf(zone, ms) - Math.floor(ms / SECOND) * SECOND;
}

/** The first whole minute in (lo, hi] whose offset differs from `o`, the offset at `lo`. */
function firstChange(zone: string, lo: number, o: number, hi: number): number {
  let a = lo;
  let b = hi;
  while (b - a > MINUTE) {
    const m = a + Math.floor((b - a) / MINUTE / 2) * MINUTE;
    if (offsetAt(zone, m) === o) a = m;
    else b = m;
  }
  return b;
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** The first instant at or after `from` (a whole minute) whose local minute is `minute`. */
function nextHourly(zone: string, minute: number, from: number): number {
  let t = from;
  for (;;) {
    const o = offsetAt(zone, t);
    const localMinute = mod(Math.floor((t + o) / MINUTE), 60);
    const c = t + mod(minute - localMinute, 60) * MINUTE;
    if (offsetAt(zone, c) === o) return c;
    // The offset changed between t and c: continue from the change with the new offset.
    t = firstChange(zone, t, o, c);
  }
}

/**
 * The firing instant of a local wall time (written as UTC): its only instant, its first instant
 * when repeated, the transition instant when skipped.
 */
function firingOf(zone: string, wall: number): number {
  const before = offsetAt(zone, wall - DAY);
  const later = offsetAt(zone, wall + DAY);
  const candidates = before === later ? [wall - before] : [wall - before, wall - later];
  candidates.sort((x, y) => x - y);
  for (const i of candidates) {
    if (i + offsetAt(zone, i) === wall) return i;
  }
  // Skipped (clocks went forward, `later > before`): the change lies in (wall - later, wall - before].
  const lo = Math.min(...candidates);
  const hi = Math.max(...candidates);
  return firstChange(zone, lo, offsetAt(zone, lo), hi);
}

/** The ISO weekday (1 Monday … 7 Sunday) of a date written as UTC midnight. */
const isoWeekday = (ms: number) => mod(new Date(ms).getUTCDay() - 1, 7) + 1;

export function nextRunAt(trigger: Extract<Trigger, { kind: 'schedule' }>, after: Date): Date {
  if (!scheduleTrigger.safeParse(trigger).success) {
    throw new RangeError('Not a valid schedule trigger.');
  }
  const from = after instanceof Date ? after.getTime() : Number.NaN;
  if (!Number.isFinite(from)) throw new RangeError('`after` is not a valid date.');
  const zone = trigger.timeZone;
  const { minute } = trigger;
  if (trigger.every === 'hour') {
    return new Date(nextHourly(zone, minute, Math.floor(from / MINUTE) * MINUTE + MINUTE));
  }
  const hour = trigger.hour ?? 0;
  // Start a local day early: a repeated hour can put the first instant of today's firing before
  // `after` while the local clock already reads later.
  const start = new Date(wallOf(zone, from) - DAY);
  const y = start.getUTCFullYear();
  const m = start.getUTCMonth();
  const d = start.getUTCDate();
  let first = d;
  let step = 1;
  if (trigger.every === 'week') {
    first = d + mod((trigger.weekday ?? 1) - isoWeekday(Date.UTC(y, m, d)), 7);
    step = 7;
  }
  for (let k = 0; ; k++) {
    const wall =
      trigger.every === 'month'
        ? Date.UTC(y, m + k, trigger.monthDay ?? 1, hour, minute)
        : Date.UTC(y, m, first + k * step, hour, minute);
    const firing = firingOf(zone, wall);
    if (firing > from) return new Date(firing);
  }
}
