// The text of an instant. The generated tests ask for hundreds of thousands of them, the same few again and again,
// and nearly all on a whole minute.

const MINUTE = 60_000;
const DAY = 86_400_000;
const two = (n: number) => String(n).padStart(2, '0');
/** What follows the day at each minute of it. */
const TIMES = Array.from(
  { length: 1440 },
  (_, n) => `T${two(Math.floor(n / 60))}:${two(n % 60)}:00.000Z`,
);

/** The text of a day, by its number since 1970. */
const days = new Map<number, string>();

/** `new Date(ms).toISOString()`. */
export function iso(ms: number): string {
  const n = Math.floor(ms / DAY);
  const time = TIMES[(ms - n * DAY) / MINUTE];
  // after the last day there is an instant it cannot write
  if (time === undefined || n >= 100_000_000) return new Date(ms).toISOString();
  let day = days.get(n);
  if (day === undefined) {
    day = new Date(ms).toISOString().split('T')[0] as string;
    if (days.size >= 2000) days.clear();
    days.set(n, day);
  }
  return day + time;
}
