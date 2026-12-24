// The one file of @erp/posts that knows instants: UTC text to milliseconds and back, and real days.
// It reads no clock; `test/pure.test.ts` allows `Date` here and nowhere else.

/** `YYYY-MM-DDTHH:MM:SS[.mmm]Z`; whether the instant is real is asked afterwards. */
const INSTANT = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{3})?Z$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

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
  if (ms === null) throw new TypeError(`not a UTC instant: ${JSON.stringify(text)}`);
  return ms;
}

/** The UTC instant `ms`, with milliseconds; a TypeError outside the years 0000 to 9999. */
export function instantOf(ms: number): string {
  if (!(ms >= FIRST && ms <= LAST)) throw new TypeError(`no instant: ${ms}`);
  return new Date(ms).toISOString();
}

/** Whether `text` is a real day, `YYYY-MM-DD`. */
export function isDay(text: string): boolean {
  return typeof text === 'string' && DAY.test(text) && read(`${text}T00:00:00Z`) !== null;
}
