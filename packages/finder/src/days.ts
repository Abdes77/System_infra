// Days, hours, holidays, mailbox allowance and brake (TLFKS11a, Q39.111). The one place of the
// package that reads a wall clock, through `Intl`.
import holidays from './data/holidays.json' with { type: 'json' };
import zones from './data/zones.json' with { type: 'json' };
import { dayNumber } from './internal/dates.ts';
import { hash53 } from './internal/hash.ts';
import type { BrakeFacts } from './types.ts';

/** How many letters a mailbox may send a day, after `sendingDays` days on which letters left. */
export function mailboxAllowance(sendingDays: number): number {
  if (!Number.isInteger(sendingDays) || sendingDays < 0) return 5;
  return Math.min(30, 5 + 5 * Math.floor(sendingDays / 5));
}

/** Why a mailbox must pause, or null. */
export function brakeOf({ letters, returned, stopped }: BrakeFacts): 'returned' | 'stopped' | null {
  const among = (numbers: readonly number[], from: number, to: number): number =>
    [...new Set(numbers)].filter((n) => Number.isInteger(n) && n >= from && n <= to).length;
  if (letters >= 100) {
    if (among(returned, letters - 99, letters) >= 8) return 'returned';
    return among(stopped, Math.max(1, letters - 199), letters) >= 10 ? 'stopped' : null;
  }
  return among(returned, 1, Math.min(40, letters)) >= 3 ? 'returned' : null;
}

interface Place {
  /** The zones of a place whose longitude does not say more. */
  apart: string[];
  /** `[from, to, zone]`: the degrees west between which a place may be in the zone. */
  bands?: (number | string)[][];
}

const PLACES: Record<string, Place> = zones;
const HOLIDAYS: Record<string, Record<string, string>> = holidays;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const formats = new Map<string, Intl.DateTimeFormat>();

function zonesOf(place: Place, longitude: number | null): string[] {
  const west = longitude === null ? Number.NaN : -longitude;
  const found = (place.bands ?? [])
    .filter(([from, to]) => west >= Number(from) && west <= Number(to))
    .map(([, , zone]) => String(zone));
  return found.length > 0 ? found : place.apart;
}

/** How far the wall clock of `zone` is ahead of UTC at `at`, in milliseconds. */
function offsetAt(zone: string, at: number): number {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formats.set(zone, format);
  }
  const parts: Record<string, number> = {};
  for (const { type, value } of format.formatToParts(at)) parts[type] = Number(value);
  const { year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0 } = parts;
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(at / 1000) * 1000;
}

/** The instant at which the clock of `zone` shows `wall`; not for the hours of a clock change. */
function instantOf(zone: string, wall: number): number {
  return wall - offsetAt(zone, wall - offsetAt(zone, wall));
}

/** `day` is the midnight UTC that starts it. */
function isWorkingDay(country: string, day: number): boolean {
  const weekday = new Date(day).getUTCDay();
  const text = new Date(day).toISOString();
  const list = HOLIDAYS[country]?.[text.slice(0, 4)];
  return weekday !== 0 && weekday !== 6 && !list?.split('|').includes(text.slice(5, 10));
}

function instantOfText(text: string): number | null {
  const parts =
    /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/.exec(
      text,
    );
  return parts && dayNumber(String(parts[1])) !== null ? Date.parse(text) : null;
}

/**
 * The moment the next letter may go to a place: 3 to 12 minutes after `after`, on a working day of
 * the country from 08:00 to before 17:00 in every zone the place may be in. Null for a country
 * without zones or an `after` that is no instant.
 */
export function sendAt(
  country: string,
  longitude: number | null,
  after: string,
  seed: string,
): string | null {
  const place = Object.hasOwn(PLACES, country) ? PLACES[country] : undefined;
  const from = instantOfText(after);
  if (!place || from === null) return null;
  const gap = (180 + (hash53(seed) % 541)) * 1000;
  const moment = from + gap;
  const there = zonesOf(place, longitude);
  // The zones of a place share their hours of one calendar day, so one day is looked at in turn.
  const first = Math.floor(moment / DAY) * DAY - DAY;
  for (let day = first; day < first + 60 * DAY; day += DAY) {
    if (!isWorkingDay(country, day)) continue;
    const opens = Math.max(...there.map((zone) => instantOf(zone, day + 8 * HOUR)));
    const closes = Math.min(...there.map((zone) => instantOf(zone, day + 17 * HOUR)));
    if (moment < closes) return new Date(moment < opens ? opens + gap : moment).toISOString();
  }
  return null;
}
