// The times of an automatic plan. Each week has the same pattern of wall times, made from the plan
// alone; the pattern is then read in the plan's zone and cut to the span that is asked for.
import type { PlanDoc } from './plan.ts';
import { instantOf, msOf, offsetOf } from './time.ts';

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** Between two slots, in minutes. */
const APART = 180;
/** A channel takes at most this many automatic posts a day (`posts_day_channel`). */
const PER_DAY = 3;
/** Of a longer window only so many minutes count: the next day's first slot stays 3 hours away. */
const LONGEST = 24 * 60 - APART;
const SPAN_DAYS = 400;
const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** What the pattern of a week is made from. */
interface Week {
  zone: string;
  seed: number;
  /** 1 Monday to 7 Sunday, each once, in order. */
  days: number[];
  /** First minute of the day's window, and how many minutes follow it. */
  first: number;
  width: number;
  perDay: number;
  count: number;
}

/** A 32-bit finalizer (MurmurHash3's): near inputs give unlike numbers. */
function mix(value: number): number {
  let x = value;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}

/** The plan's own number (FNV-1a over its id, then mixed). */
function numberOf(id: string): number {
  let hash = 0x811c9dc5;
  for (let at = 0; at < id.length; at += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(at), 0x01000193);
  }
  return mix(hash);
}

function minuteOf(text: unknown): number {
  const parts = typeof text === 'string' ? CLOCK.exec(text) : null;
  if (parts === null) throw new TypeError(`hours: not a time HH:MM: ${JSON.stringify(text)}`);
  return Number(parts[1]) * 60 + Number(parts[2]);
}

/** The week of `plan`; a TypeError that begins with the member's name for a plan outside its type. */
function weekOf(plan: PlanDoc): Week {
  const { id, timeZone, perWeek, days, hours } = plan;
  if (typeof id !== 'string') throw new TypeError('id: not a text');
  if (Number.isNaN(offsetOf(timeZone, 0))) {
    throw new TypeError(`timeZone: unknown zone ${JSON.stringify(timeZone)}`);
  }
  if (!Number.isInteger(perWeek) || perWeek < 1 || perWeek > 14) {
    throw new TypeError(`perWeek: not 1 to 14: ${perWeek}`);
  }
  const isDayOfWeek = (day: number) => Number.isInteger(day) && day >= 1 && day <= 7;
  if (!Array.isArray(days) || days.length === 0 || !days.every(isDayOfWeek)) {
    throw new TypeError(`days: not some of 1 to 7: ${JSON.stringify(days)}`);
  }
  const first = minuteOf(hours?.from);
  const last = minuteOf(hours?.to);
  if (first > last) throw new TypeError('hours: `from` is after `to`');
  const chosen = [...new Set<number>(days)].sort((a, b) => a - b);
  const width = Math.min(last - first, LONGEST);
  const perDay = Math.min(PER_DAY, Math.floor(width / APART) + 1);
  return {
    zone: timeZone,
    seed: numberOf(id),
    days: chosen,
    first,
    width,
    perDay,
    count: Math.min(perWeek, chosen.length * perDay),
  };
}

/**
 * The wall minutes of each day of the week, by weekday (0 Monday). The slots are spread over the days
 * as evenly as they go. Of a day with k slots, the window less the 3 hours between them is cut into k
 * equal pieces, and slot i takes a minute of piece i, after i times 3 hours: so every slot lies in the
 * i-th of k equal pieces of the window, and no two are nearer than 3 hours.
 */
function patternOf({ seed, days, first, width, count }: Week): number[][] {
  const pattern: number[][] = [[], [], [], [], [], [], []];
  const n = days.length;
  const extra = count % n;
  const turn = seed % n;
  for (const [at, day] of days.entries()) {
    const more = Math.floor(((at + turn + 1) * extra) / n) - Math.floor(((at + turn) * extra) / n);
    const k = Math.floor(count / n) + more;
    const free = width - APART * (k - 1);
    for (let i = 0; i < k; i += 1) {
      const low = Math.floor((i * free) / k);
      const high = Math.floor(((i + 1) * free) / k);
      const chance = mix(seed ^ Math.imul(day * PER_DAY + i, 0x9e3779b1));
      pattern[day - 1]?.push(first + i * APART + low + (chance % (high - low + 1)));
    }
  }
  return pattern;
}

/** The most slots a week the days and hours of `plan` can hold. */
export function slotRoom(plan: PlanDoc): number {
  const { days, perDay } = weekOf(plan);
  return days.length * perDay;
}

function msOfMember(name: 'from' | 'to', text: string): number {
  try {
    return msOf(text);
  } catch {
    throw new TypeError(`${name}: not a UTC instant: ${JSON.stringify(text)}`);
  }
}

/**
 * The slots of `plan` from `from` (included) to `to` (not), in order, at most 400 days. A wall time
 * the clocks skip moves forward by the gap; one they show twice is the first. A slot that then comes
 * less than 3 hours after one of the pattern before it is left out.
 */
export function slotsBetween(plan: PlanDoc, from: string, to: string): string[] {
  const week = weekOf(plan);
  const start = msOfMember('from', from);
  const end = msOfMember('to', to);
  if (end < start) throw new TypeError('to: before `from`');
  if (end - start > SPAN_DAYS * DAY_MS) throw new TypeError(`to: more than ${SPAN_DAYS} days`);
  const pattern = patternOf(week);

  // The zone's offset at 00:00 UTC of a day, asked once.
  const offsets = new Map<number, number>();
  const offsetOfDay = (day: number): number => {
    let offset = offsets.get(day);
    if (offset === undefined) {
      offset = offsetOf(week.zone, day * DAY_MS);
      offsets.set(day, offset);
    }
    return offset;
  };
  /** The instant of the wall time `minute` on the day `day` (days since 1970-01-01). */
  const instantAt = (day: number, minute: number): number => {
    const wall = day * DAY_MS + minute * MINUTE_MS;
    // The offsets well before and well after: unlike only when the clocks change in between.
    const before = offsetOfDay(day - 2);
    const after = offsetOfDay(day + 3);
    if (before === after) return wall - before;
    // The larger offset gives the earlier instant; with neither right, the time is in a gap.
    for (const offset of [Math.max(before, after), Math.min(before, after)]) {
      if (offsetOf(week.zone, wall - offset) === offset) return wall - offset;
    }
    return wall - before;
  };
  const wallDayOf = (ms: number) => Math.floor((ms + offsetOf(week.zone, ms)) / DAY_MS);

  const slots: string[] = [];
  // The pattern's instants so far, left out or not: a slot is judged by them alone, so the answer
  // does not depend on where the span begins. Four days before it are more than any gap moves.
  const seen: number[] = [];
  // Those of them that are 3 hours from the ones before: only they count for the 3 a day.
  const apart: number[] = [];
  const lastDay = Math.floor(end / DAY_MS) + 2;
  for (let day = Math.floor(start / DAY_MS) - 4; day <= lastDay; day += 1) {
    // 1970-01-01 was a Thursday.
    const weekday = (((day + 3) % 7) + 7) % 7;
    for (const minute of pattern[weekday] ?? []) {
      const ms = instantAt(day, minute);
      const earlier = seen.slice(-PER_DAY * PER_DAY);
      seen.push(ms);
      if (earlier.some((other) => ms - other < APART * MINUTE_MS)) continue;
      const third = apart.at(-PER_DAY);
      apart.push(ms);
      if (ms < start || ms >= end) continue;
      // A gap at midnight can carry a slot into the next day, which then has its three.
      if (third !== undefined && offsetOfDay(day - 2) !== offsetOfDay(day + 3)) {
        if (wallDayOf(third) === wallDayOf(ms)) continue;
      }
      slots.push(instantOf(ms));
    }
  }
  return slots;
}
