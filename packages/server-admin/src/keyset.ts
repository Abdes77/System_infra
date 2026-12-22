// The time key of a list cursor (keyset paging): `YYYY-MM-DDTHH:MM:SS.ffffffZ`, UTC. It keeps
// microseconds, which a JavaScript `Date` drops, so a list neither skips nor repeats rows.

/** The precise time of a row as a cursor keeps it (microseconds, UTC). */
export const MICRO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/**
 * True when the cursor's time exists (no month 13, no 30 February, no year 0000, which
 * JavaScript accepts and PostgreSQL does not), so the query can read it.
 */
export const microTimeExists = (key: string): boolean => {
  if (key.startsWith('0000')) return false;
  const ms = key.slice(0, 23);
  const at = new Date(`${ms}Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 23) === ms;
};
