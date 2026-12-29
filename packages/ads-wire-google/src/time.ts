// Days and times (Q41.609). Days are `YYYY-MM-DD` texts. Nothing here reads a clock or the time
// zone of the process: a time in a zone comes from `Intl.DateTimeFormat` with that zone.

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}:\d{2})$/;
/** Google's form, with or without an offset: `2026-01-01 12:32:45-08:00`. */
const LOCAL = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}(?:\.\d+)?)(Z|[+-]\d{2}:\d{2})?$/;
const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?$/;
const OFFSET = /^([+-])(0\d|1[0-4]):([0-5]\d)$/;
/** A zone name in IANA form; offsets such as `+01:00` are not names. */
const ZONE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/** Midnight UTC of a real calendar day from the year 0001 on, else null. */
function midnight(day: unknown): number | null {
  if (typeof day !== 'string' || !DAY.test(day) || day.startsWith('0000')) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  // A day the month does not have is refused or moved on by the parser; either way it differs.
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(day) ? ms : null;
}

export function checkDay(day: string, what: string): string {
  if (midnight(day) === null) throw new TypeError(`${what} is not a day YYYY-MM-DD`);
  return day;
}

export function dayStart(day: string): string {
  return `${checkDay(day, 'day')} 00:00:00`;
}

export function dayEnd(day: string): string {
  return `${checkDay(day, 'day')} 23:59:59`;
}

/** Days from `from` to `to`; 0 for the same day, negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  checkDay(from, 'from');
  checkDay(to, 'to');
  return ((midnight(to) as number) - (midnight(from) as number)) / DAY_MS;
}

/** The instant of a clock time read as UTC, in milliseconds. `start` is the `midnight` of its day. */
function asUtc(start: number | null, clock: string, what: string): number {
  if (start === null || !CLOCK.test(clock)) throw new TypeError(`${what} is not a real time`);
  const [hour, minute, second] = clock.split(':') as [string, string, string];
  // Thousandths are kept, anything finer is cut off.
  const [whole, fraction = ''] = second.split('.') as [string, string?];
  const millis = Number(fraction.slice(0, 3).padEnd(3, '0'));
  return start + ((Number(hour) * 60 + Number(minute)) * 60 + Number(whole)) * 1000 + millis;
}

function offsetMs(offset: string, what: string): number {
  if (offset === 'Z') return 0;
  const match = OFFSET.exec(offset);
  if (match === null) throw new TypeError(`${what} has no valid offset`);
  const size = (Number(match[2]) * 60 + Number(match[3])) * 60_000;
  return match[1] === '-' ? -size : size;
}

/** The day of the month and the clock, two digits each. */
const DAY_AND_CLOCK: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
};
/** The four numbers in the text of such a formatter. */
const NUMBERS = /^(\d+)\D+(\d+)\D+(\d+)\D+(\d+)$/;
const WHOLE: Intl.DateTimeFormatOptions = {
  ...DAY_AND_CLOCK,
  era: 'short',
  year: 'numeric',
  month: '2-digit',
};

function formatterOf(timeZone: string, members: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  if (typeof timeZone === 'string' && ZONE.test(timeZone)) {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone,
        calendar: 'gregory',
        numberingSystem: 'latn',
        hourCycle: 'h23',
        ...members,
      });
    } catch {
      // The error of `Intl` names the value; ours does not.
    }
  }
  throw new TypeError('timeZone is not a known time zone');
}

/** `YYYY-MM-DD HH:MM:SS` of the instant in the formatter's zone. */
function wallClock(formatter: Intl.DateTimeFormat, ms: number): string {
  const parts = formatter.formatToParts(new Date(ms));
  const pick = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  const year = pick('year').padStart(4, '0');
  if (pick('era') !== 'AD' || year.length !== 4) {
    throw new TypeError('the time is outside the years 0001 to 9999');
  }
  return `${year}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}:${pick('second')}`;
}

export function localText(instant: string, timeZone: string): string {
  const match = typeof instant === 'string' ? INSTANT.exec(instant) : null;
  if (match === null) throw new TypeError('instant is not an ISO time with an offset');
  const [, day, clock, offset] = match as unknown as [string, string, string, string];
  const ms = asUtc(midnight(day), clock, 'instant') - offsetMs(offset, 'instant');
  return wallClock(formatterOf(timeZone, WHOLE), ms);
}

/**
 * What the zone's clock is ahead of UTC at the instant; `ms` is a whole second and the formatter one
 * of `DAY_AND_CLOCK`. Its text (`24, 20:00:00`) takes a third of the time of `formatToParts`.
 */
function zoneOffset(formatter: Intl.DateTimeFormat, ms: number): number {
  const shown = NUMBERS.exec(formatter.format(ms)) as RegExpExecArray;
  const day = Number(shown[1]);
  const utc = new Date(ms);
  // The two clocks are less than a day apart, so the days of the month tell which one is ahead.
  // This needs no year, so it also holds at the ends of the years we write.
  let days = 0;
  if (day !== utc.getUTCDate()) {
    days = day === new Date(ms + DAY_MS).getUTCDate() ? 1 : -1;
  }
  const local = (Number(shown[2]) * 60 + Number(shown[3])) * 60 + Number(shown[4]);
  const universal = (utc.getUTCHours() * 60 + utc.getUTCMinutes()) * 60 + utc.getUTCSeconds();
  return (days * 86_400 + local - universal) * 1000;
}

/** `zoneOffset` for one zone. */
type OffsetAt = (ms: number) => number;

/**
 * `zoneOffset` that asks once for each hour: no zone changes its clock twice within one, so what
 * holds at both ends of an hour of UTC holds in between. In an hour with a change it asks each time.
 */
function offsetReader(formatter: Intl.DateTimeFormat): OffsetAt {
  const hours = new Map<number, number>();
  const atHour = (hour: number): number => {
    const known = hours.get(hour);
    if (known !== undefined) return known;
    const offset = zoneOffset(formatter, hour * HOUR_MS);
    hours.set(hour, offset);
    return offset;
  };
  return (ms) => {
    const hour = Math.floor(ms / HOUR_MS);
    const offset = atHour(hour);
    return offset === atHour(hour + 1) ? offset : zoneOffset(formatter, ms);
  };
}

/** What the zone's clock is ahead of UTC before and after a day. */
type Offsets = readonly [before: number, after: number];

/** Two days to each side lie beyond any offset, also when a zone skipped a whole day. */
const offsetsAround = (offsetAt: OffsetAt, midnightOfDay: number): Offsets => [
  offsetAt(midnightOfDay - 2 * DAY_MS),
  offsetAt(midnightOfDay + 3 * DAY_MS),
];

/**
 * The instant at which the zone's clock shows `wall` (a wall time read as UTC, a whole second). A
 * time that comes twice gives the earlier instant; a skipped time gives the instant of the jump,
 * the first one after it.
 */
function instantOf(offsetAt: OffsetAt, wall: number, [before, after]: Offsets): number {
  const found = [...new Set([before, offsetAt(wall), after])]
    .filter((offset) => offsetAt(wall - offset) === offset)
    .map((offset) => wall - offset);
  if (found.length > 0) return Math.min(...found);
  // No instant shows this time: search the jump between the two readings, to the second.
  let low = wall - after;
  let high = wall - before;
  while (high - low > 1000) {
    const middle = low + Math.floor((high - low) / 2000) * 1000;
    if (offsetAt(middle) === before) low = middle;
    else high = middle;
  }
  return high;
}

export const utcOf = (text: string, timeZone: string): string => utcReader(timeZone)(text);

/**
 * Turns many times of one zone into UTC. A formatter is slow to make, and an answer can hold 10,000
 * times: it is made once, and what holds for a whole day is asked once for each day.
 */
export function utcReader(timeZone: string): (text: string) => string {
  const offsetAt = offsetReader(formatterOf(timeZone, DAY_AND_CLOCK));
  const starts = new Map<string, number | null>();
  const startOf = (day: string): number | null => {
    const known = starts.get(day);
    if (known !== undefined) return known;
    const start = midnight(day);
    starts.set(day, start);
    return start;
  };
  const days = new Map<string, Offsets>();
  const around = (day: string): Offsets => {
    const known = days.get(day);
    if (known !== undefined) return known;
    const offsets = offsetsAround(offsetAt, startOf(day) as number);
    days.set(day, offsets);
    return offsets;
  };
  return (text) => utcFrom(text, offsetAt, startOf, around);
}

function utcFrom(
  text: string,
  offsetAt: OffsetAt,
  startOf: (day: string) => number | null,
  around: (day: string) => Offsets,
): string {
  const match = typeof text === 'string' ? LOCAL.exec(text) : null;
  if (match === null) throw new TypeError('text is not a time YYYY-MM-DD HH:MM:SS');
  const [, day, clock, offset] = match as unknown as [string, string, string, string | undefined];
  const wall = asUtc(startOf(day), clock, 'text');
  let ms: number;
  if (offset !== undefined) {
    ms = wall - offsetMs(offset, 'text');
  } else {
    const millis = ((wall % 1000) + 1000) % 1000;
    ms = instantOf(offsetAt, wall - millis, around(day)) + millis;
  }
  const iso = new Date(ms).toISOString();
  if (!/^(?!0000)\d{4}-/.test(iso)) {
    throw new TypeError('text is outside the years 0001 to 9999');
  }
  return iso;
}
