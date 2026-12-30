// When a doubtful call is read back (Q41.1224, Q41.1242), and the time that counts for it: hours under a
// seal, a stop of the manager or a switched-off key do not (`pausedSeconds`). Pure.

const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

const LOOKS_MS = [5 * MINUTE_MS, 15 * MINUTE_MS, HOUR_MS, 6 * HOUR_MS, DAY_MS];

const INSTANT = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;

/** As `millis`, but NaN for anything else: it compares as false. */
export function millisOrNaN(value: string): number {
  const result = INSTANT.test(value) ? Date.parse(value) : Number.NaN;
  // `Date.parse` reads 30 February as 2 March and 24:00 as the next day: a text must be what it is read as.
  const same =
    !Number.isNaN(result) && new Date(result).toISOString().slice(0, 19) === value.slice(0, 19);
  return same ? result : Number.NaN;
}

/** An ISO 8601 instant in UTC, in milliseconds; anything else throws. */
export function millis(value: string): number {
  const result = millisOrNaN(value);
  if (Number.isNaN(result)) throw new RangeError('not an instant in UTC');
  return result;
}

/** The instant in the one form that is stored and compared: UTC, whole milliseconds. */
export const instant = (value: string): string => new Date(millis(value)).toISOString();

function pausedMs(pausedSeconds: number): number {
  if (!Number.isFinite(pausedSeconds) || pausedSeconds < 0) {
    throw new RangeError('the paused time must be 0 or more seconds');
  }
  return pausedSeconds * 1000;
}

/** The allowed time that lies between `sentAt` and `at`. */
export function allowedMs(input: { sentAt: string; at: string; pausedSeconds: number }): number {
  return millis(input.at) - millis(input.sentAt) - pausedMs(input.pausedSeconds);
}

/** How many complete reads must have found nothing before their silence means anything. */
export const MIN_READS = 3;

/** Whether `at` lies a whole allowed day after `sentAt`: only then does silence mean anything. */
export const isDayAfter = (input: { sentAt: string; at: string; pausedSeconds: number }): boolean =>
  allowedMs(input) >= DAY_MS;

/** 5, 15, 60 minutes, 6 and 24 hours after sentAt, then daily; pausedSeconds do not count. */
export function nextLookAt(input: { sentAt: string; now: string; pausedSeconds: number }): string {
  const { sentAt, now, pausedSeconds } = input;
  const elapsed = allowedMs({ sentAt, at: now, pausedSeconds });
  const look =
    LOOKS_MS.find((offset) => offset > elapsed) ?? (Math.floor(elapsed / DAY_MS) + 1) * DAY_MS;
  return new Date(millis(sentAt) + pausedMs(pausedSeconds) + look).toISOString();
}
