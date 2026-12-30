// The one file of the package that knows instants. It reads no clock; `test/pure.test.ts` allows `Date`
// here and nowhere else. `msOf` and `instantOf` are those of packages/posts/src/time.ts, which its entry
// does not hand out.

/** `YYYY-MM-DDTHH:MM:SS[.mmm]Z`; whether the instant is real is asked afterwards. */
const INSTANT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{3})?Z$/;
/** The same without parts of a second and with the distance from UTC: `+0000`, `+01:00` or `Z`. */
const META_INSTANT =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:Z|([+-])([01]\d|2[0-3]):?([0-5]\d))$/;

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
  // Without the text: it may be one of Meta's.
  if (ms === null) throw new TypeError('not a UTC instant');
  return ms;
}

const isInYears = (ms: number): boolean => ms >= FIRST && ms <= LAST;

/** The UTC instant `ms`, with milliseconds; a TypeError outside the years 0000 to 9999. */
export function instantOf(ms: number): string {
  if (!isInYears(ms)) throw new TypeError(`no instant: ${ms}`);
  return new Date(ms).toISOString();
}

/** The milliseconds from a kept instant to `now`; infinite when none is kept or it lies ahead. */
export function ageOf(kept: string | undefined, now: string): number {
  const age = kept === undefined ? -1 : msOf(now) - msOf(kept);
  return age < 0 ? Number.POSITIVE_INFINITY : age;
}

/**
 * A time as Meta writes it, as a UTC instant: `2026-12-24T18:31:28+0000`, the same with `Z` or `+01:00`,
 * or whole seconds since 1970 as a number or in digits. Null for anything else.
 */
export function metaInstant(value: unknown): string | null {
  const ms = typeof value === 'string' ? (writtenMs(value) ?? secondsMs(value)) : secondsMs(value);
  return ms !== null && isInYears(ms) ? instantOf(ms) : null;
}

function writtenMs(text: string): number | null {
  const parts = META_INSTANT.exec(text);
  if (parts === null) return null;
  const local = read(`${parts[1]}Z`);
  if (local === null) return null;
  const minutes = Number(parts[3] ?? 0) * 60 + Number(parts[4] ?? 0);
  return parts[2] === '-' ? local + minutes * 60_000 : local - minutes * 60_000;
}

function secondsMs(value: unknown): number | null {
  const seconds = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(seconds) && (seconds as number) >= 0
    ? (seconds as number) * 1000
    : null;
}
