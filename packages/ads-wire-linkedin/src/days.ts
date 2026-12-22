// Days as 'YYYY-MM-DD' and instants as ISO text, both in UTC. The clock is never read.

export const DAY_MS = 86_400_000;

/** The day an instant (epoch milliseconds) falls on. */
export function dayOf(ms: number): string {
  const date = new Date(ms);
  const day = Number.isNaN(date.getTime()) ? '' : date.toISOString().split('T')[0];
  // Years outside 0 to 9999 have a sign and six digits.
  if (day?.length !== 10) throw new TypeError('Not an instant of the years 0 to 9999');
  return day;
}

/** The first instant of a day, in epoch milliseconds. */
export function dayStart(day: string): number {
  const ms = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)
    ? Date.parse(`${day}T00:00:00.000Z`)
    : Number.NaN;
  // A day such as 30 February is refused, or read as one of March.
  if (Number.isNaN(ms) || dayOf(ms) !== day) throw new TypeError('Not a day as YYYY-MM-DD');
  return ms;
}

export function addDays(day: string, n: number): string {
  if (!Number.isSafeInteger(n)) throw new TypeError('Not a whole number of days');
  return dayOf(dayStart(day) + n * DAY_MS);
}

/** Epoch milliseconds of an instant as `2026-12-21T10:00:00.000Z`. */
export function instantOf(text: string): number {
  // Without the Z the instant would depend on the zone of the server.
  const ms = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,9})?Z$/.test(text)
    ? Date.parse(text)
    : Number.NaN;
  if (Number.isNaN(ms) || dayOf(ms) !== text.split('T')[0]) {
    throw new TypeError('Not an instant as ISO text in UTC');
  }
  return ms;
}
