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

/** The instant of a day and a clock time read as UTC, in milliseconds. */
function asUtc(day: string, clock: string, what: string): number {
  const start = midnight(day);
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

function formatterOf(timeZone: string): Intl.DateTimeFormat {
  if (typeof timeZone === 'string' && ZONE.test(timeZone)) {
    try {
      return new Intl.DateTimeFormat('en-US', {
        timeZone,
        calendar: 'gregory',
        numberingSystem: 'latn',
        era: 'short',
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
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
  const ms = asUtc(day, clock, 'instant') - offsetMs(offset, 'instant');
  return wallClock(formatterOf(timeZone), ms);
}

/** What the zone's clock is ahead of UTC at the instant; `ms` is a whole second. */
function zoneOffset(formatter: Intl.DateTimeFormat, ms: number): number {
  const parts = formatter.formatToParts(new Date(ms));
  const pick = (type: string): number => Number(parts.find((part) => part.type === type)?.value);
  const utc = new Date(ms);
  // The two clocks are less than a day apart, so the days of the month tell which one is ahead.
  // This needs no year, so it also holds at the ends of the years we write.
  let days = 0;
  if (pick('day') !== utc.getUTCDate()) {
    days = pick('day') === new Date(ms + DAY_MS).getUTCDate() ? 1 : -1;
  }
  const local = (pick('hour') * 60 + pick('minute')) * 60 + pick('second');
  const universal = (utc.getUTCHours() * 60 + utc.getUTCMinutes()) * 60 + utc.getUTCSeconds();
  return (days * 86_400 + local - universal) * 1000;
}

/** What the zone's clock is ahead of UTC before and after a day. */
type Offsets = readonly [before: number, after: number];

/** Two days to each side lie beyond any offset, also when a zone skipped a whole day. */
const offsetsAround = (formatter: Intl.DateTimeFormat, midnightOfDay: number): Offsets => [
  zoneOffset(formatter, midnightOfDay - 2 * DAY_MS),
  zoneOffset(formatter, midnightOfDay + 3 * DAY_MS),
];

/**
 * The instant at which the zone's clock shows `wall` (a wall time read as UTC, a whole second). A
 * time that comes twice gives the earlier instant; a skipped time gives the instant of the jump,
 * the first one after it.
 */
function instantOf(formatter: Intl.DateTimeFormat, wall: number, [before, after]: Offsets): number {
  const found = [...new Set([before, zoneOffset(formatter, wall), after])]
    .filter((offset) => zoneOffset(formatter, wall - offset) === offset)
    .map((offset) => wall - offset);
  if (found.length > 0) return Math.min(...found);
  // No instant shows this time: search the jump between the two readings, to the second.
  let low = wall - after;
  let high = wall - before;
  while (high - low > 1000) {
    const middle = low + Math.floor((high - low) / 2000) * 1000;
    if (zoneOffset(formatter, middle) === before) low = middle;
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
  const formatter = formatterOf(timeZone);
  const days = new Map<string, Offsets>();
  const around = (day: string): Offsets => {
    const offsets = days.get(day) ?? offsetsAround(formatter, midnight(day) as number);
    days.set(day, offsets);
    return offsets;
  };
  return (text) => utcFrom(text, formatter, around);
}

function utcFrom(
  text: string,
  formatter: Intl.DateTimeFormat,
  around: (day: string) => Offsets,
): string {
  const match = typeof text === 'string' ? LOCAL.exec(text) : null;
  if (match === null) throw new TypeError('text is not a time YYYY-MM-DD HH:MM:SS');
  const [, day, clock, offset] = match as unknown as [string, string, string, string | undefined];
  const wall = asUtc(day, clock, 'text');
  let ms: number;
  if (offset !== undefined) {
    ms = wall - offsetMs(offset, 'text');
  } else {
    const millis = ((wall % 1000) + 1000) % 1000;
    ms = instantOf(formatter, wall - millis, around(day)) + millis;
  }
  const iso = new Date(ms).toISOString();
  if (!/^(?!0000)\d{4}-/.test(iso)) {
    throw new TypeError('text is outside the years 0001 to 9999');
  }
  return iso;
}
