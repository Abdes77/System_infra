// Times of the leads: ISO text in UTC outside, milliseconds to compare. No clock here.

export const MINUTE_MS = 60_000;
export const DAY_MS = 24 * 60 * MINUTE_MS;

/** The instant in milliseconds; a time that cannot be read is an error that does not repeat it. */
export function instant(text: string): number {
  const at = Date.parse(text);
  if (Number.isNaN(at)) throw new Error('lead_time_unreadable');
  return at;
}

export const iso = (at: number): string => new Date(at).toISOString();

/** A `timestamptz` column as ISO text in UTC, to the millisecond or the microsecond. */
export const isoColumn = (column: string, digits: 'MS' | 'US' = 'MS'): string =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.${digits}"Z"')`;
