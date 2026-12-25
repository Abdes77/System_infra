// The one file of the package that knows instants. It reads no clock; `test/pure.test.ts` allows `Date`
// here and nowhere else. `msOf` and `instantOf` are those of packages/posts/src/time.ts, which its entry
// does not hand out.

/** `YYYY-MM-DDTHH:MM:SS[.mmm]Z`; whether the instant is real is asked afterwards. */
const INSTANT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{3})?Z$/;

/** The first and the last instant whose year has four digits. */
const FIRST = Date.parse('0000-01-01T00:00:00.000Z');
const LAST = Date.parse('9999-12-31T23:59:59.999Z');

/** The milliseconds of `text`, or null when it is no real instant in the form above. */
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
  // Without the text: it may be one of LinkedIn's.
  if (ms === null) throw new TypeError('not a UTC instant');
  return ms;
}

/** The UTC instant `ms`, with milliseconds; a TypeError outside the years 0000 to 9999. */
export function instantOf(ms: number): string {
  if (!(ms >= FIRST && ms <= LAST)) throw new TypeError('no instant');
  return new Date(ms).toISOString();
}

/**
 * A time as LinkedIn writes it, milliseconds since 1970 as a number or in digits, as a UTC instant. Null
 * for anything else, 0 among it: no post or comment is that old, so it stands for "not known".
 */
export function linkedInInstant(value: unknown): string | null {
  const ms = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof ms === 'number' && Number.isInteger(ms) && ms > 0 && ms <= LAST
    ? instantOf(ms)
    : null;
}
