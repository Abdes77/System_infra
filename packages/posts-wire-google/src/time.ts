// The one file of the package that knows instants and days. It reads no clock; `test/pure.test.ts` allows
// `Date` here and nowhere else. `msOf` and `instantOf` are those of packages/posts/src/time.ts, which its
// entry does not hand out.

/** `YYYY-MM-DDTHH:MM:SS[.mmm]Z`; whether the instant is real is asked afterwards. */
const INSTANT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{3})?Z$/;
/** The same as Google writes it: 0 to 9 digits of a second, and `Z` or a distance such as `+01:00`. */
const GOOGLE_INSTANT =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(?:Z|([+-])([01]\d|2[0-3]):([0-5]\d))$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A day has ended everywhere at 12:00 UTC of the next one: UTC-12 is the last zone. */
const OVER_AFTER_MS = 36 * 3_600_000;

/** The first and the last instant whose year has four digits. */
const FIRST = Date.parse('0000-01-01T00:00:00.000Z');
const LAST = Date.parse('9999-12-31T23:59:59.999Z');

/** The milliseconds of `text`, or null when it is no real instant in the first form above. */
function read(text: string): number | null {
  const parts = INSTANT.exec(text);
  if (parts === null) return null;
  const full = `${parts[1]}${parts[2] ?? '.000'}Z`;
  const ms = Date.parse(full);
  // A day or an hour that does not exist (30 February, 24:00) is refused or rolls over to another.
  return !Number.isNaN(ms) && new Date(ms).toISOString() === full ? ms : null;
}

/** Milliseconds since 1970 of a UTC instant; a TypeError for anything else. */
export function msOf(text: string): number {
  const ms = typeof text === 'string' ? read(text) : null;
  // Without the text: it may be one of Google's.
  if (ms === null) throw new TypeError('not a UTC instant');
  return ms;
}

const isInYears = (ms: number): boolean => ms >= FIRST && ms <= LAST;

/** The UTC instant `ms`, with milliseconds; a TypeError for no number and outside the years 0000 to 9999. */
export function instantOf(ms: number): string {
  // Without the input. `null` would pass the comparisons and be 1970.
  if (typeof ms !== 'number' || !isInYears(ms)) {
    throw new TypeError('not an instant in the years 0000 to 9999');
  }
  return new Date(ms).toISOString();
}

/**
 * A time as Google writes it, as a UTC instant cut to milliseconds: `2026-12-24T18:31:28Z`, with 0 to 9
 * digits of a second and `Z` or `+01:00`. Null for anything else, never the text itself.
 */
export function googleInstant(value: unknown): string | null {
  const parts = typeof value === 'string' ? GOOGLE_INSTANT.exec(value) : null;
  if (parts === null) return null;
  const local = read(`${parts[1]}.${(parts[2] ?? '').padEnd(3, '0').slice(0, 3)}Z`);
  if (local === null) return null;
  const minutes = Number(parts[4] ?? 0) * 60 + Number(parts[5] ?? 0);
  const ms = parts[3] === '-' ? local + minutes * 60_000 : local - minutes * 60_000;
  return isInYears(ms) ? instantOf(ms) : null;
}

/** The first instant of the day `YYYY-MM-DD` in UTC; a TypeError when the text is no real day. */
function startOf(text: string): number {
  const ms = typeof text === 'string' && DAY.test(text) ? read(`${text}T00:00:00Z`) : null;
  if (ms === null) throw new TypeError('not a day');
  return ms;
}

/** The parts of a real day `YYYY-MM-DD`; a TypeError for anything else. */
export function dayOf(text: string): { year: number; month: number; day: number } {
  startOf(text);
  const [year, month, day] = text.split('-').map(Number) as [number, number, number];
  return { year, month, day };
}

/** Whether the day `day` has ended everywhere on earth at the instant `now`. */
export const isOver = (day: string, now: string): boolean =>
  msOf(now) >= startOf(day) + OVER_AFTER_MS;
