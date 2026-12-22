// Days in the account's zone and instants (Q41.711). The zone data are the engine's (`Intl`); the
// zone of the machine never matters, and no function reads the clock: `now` is handed in.
// Everything throws `TypeError` for a day, instant or zone that does not exist.

const SECOND = 1000;
const DAY = 86_400 * SECOND;

/** Making one is slow and a list needs the same one for every object; there are some 500 zones. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterOf(zone: string): Intl.DateTimeFormat {
  const known = formatters.get(zone);
  if (known) return known;
  // Without a zone the engine would take the one of the machine.
  if (typeof zone !== 'string') throw new TypeError('the time zone is missing');
  let made: Intl.DateTimeFormat;
  try {
    made = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      calendar: 'gregory',
      numberingSystem: 'latn',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    throw new TypeError('the time zone is unknown');
  }
  formatters.set(zone, made);
  return made;
}

/** What calendar and clock of the zone show at an instant (whole seconds): `2027-01-31T23:59:59`. */
function wallText(ms: number, zone: string): string {
  const part: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const { type, value } of formatterOf(zone).formatToParts(new Date(ms))) part[type] = value;
  const date = `${part.year?.padStart(4, '0')}-${part.month}-${part.day}`;
  return `${date}T${part.hour}:${part.minute}:${part.second}`;
}

/** Calendar and clock read as if they were UTC, to reckon with. */
const asUtc = (wall: string): number => Date.parse(`${wall}Z`);

/** The first second at which the zone's calendar and clock show `wall` or later. */
function firstSecond(wall: number, zone: string): number {
  // No zone is a whole day away from UTC, so the second looked for lies between these two.
  let before = wall / SECOND - DAY / SECOND;
  let from = wall / SECOND + DAY / SECOND;
  while (from - before > 1) {
    const middle = Math.floor((before + from) / 2);
    if (asUtc(wallText(middle * SECOND, zone)) < wall) before = middle;
    else from = middle;
  }
  return from * SECOND;
}

/** The instant with the offset in force, as Meta takes it: `2027-01-31T23:59:59-0500`. */
function withOffset(ms: number, day: string, zone: string): string {
  const wall = wallText(ms, zone);
  // Samoa had no 30 December 2011.
  if (!wall.startsWith(`${day}T`)) throw new TypeError(`${day} does not exist in this time zone`);
  const minutes = (asUtc(wall) - ms) / (60 * SECOND);
  // Before standard time an offset had seconds too, and this form has no place for them.
  if (!Number.isInteger(minutes)) throw new TypeError(`${day} is too long ago in this time zone`);
  const size = Math.abs(minutes);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${wall}${minutes < 0 ? '-' : '+'}${pad(Math.floor(size / 60))}${pad(size % 60)}`;
}

/** The start of a day as if it were UTC; throws on a day that does not exist. */
function midnight(day: string): number {
  const ms = /^\d{4}-\d\d-\d\d$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  // The engine reads 30 February as 2 March.
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== day) {
    throw new TypeError('a day must be a real one, written YYYY-MM-DD');
  }
  return ms;
}

/** Throws unless `day` is a day of the calendar, written `YYYY-MM-DD`. */
export function checkDay(day: string): void {
  midnight(day);
}

/** The milliseconds of an instant in ISO form with `Z` or an offset, also Meta's `+0000`. */
export function readInstant(instant: string): number {
  const parts = /^([\d-]{10})(T\d\d:\d\d:\d\d(?:\.\d{1,9})?)(?:Z|([+-]\d\d):?(\d\d))$/.exec(
    instant,
  );
  const [, day = '', time = '', hours = '+00', minutes = '00'] = parts ?? [];
  midnight(day);
  const ms = Date.parse(`${day}${time}${hours}:${minutes}`);
  if (Number.isNaN(ms)) throw new TypeError('an instant must be a real one, in ISO form');
  return ms;
}

/** The first second of a day: 00:00:00, or later on a day whose midnight the clock leaps over. */
export function dayStart(day: string, zone: string): string {
  return withOffset(firstSecond(midnight(day), zone), day, zone);
}

/** The last second of a day: 23:59:59, the second one where the clock shows it twice. */
export function dayEnd(day: string, zone: string): string {
  return withOffset(firstSecond(midnight(day) + DAY, zone) - SECOND, day, zone);
}

/**
 * The day an instant falls on in the zone. Days compare as text, so a start is still to come when
 * `startDay > localDay(ctx.now, ctx.timeZone)`.
 */
export function localDay(instant: string, zone: string): string {
  return wallText(readInstant(instant), zone).slice(0, 10);
}

/** `dayEnd` for an end that is still to come at `now`; throws when it is past. */
export function futureEnd(day: string, zone: string, now: string): string {
  const end = dayEnd(day, zone);
  if (readInstant(end) <= readInstant(now)) throw new TypeError(`${day} is already past`);
  return end;
}
