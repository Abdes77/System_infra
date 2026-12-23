// When a doubtful call is read back (Q41.1224, Q41.1242), and the time that counts for it: hours under a
// seal, a stop of the manager or a switched-off key do not (`pausedSeconds`). Pure.

const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

const LOOKS_MS = [5 * MINUTE_MS, 15 * MINUTE_MS, HOUR_MS, 6 * HOUR_MS, DAY_MS];

/** An ISO 8601 instant in milliseconds; anything else throws. */
export function millis(instant: string): number {
  const result = Date.parse(instant);
  if (Number.isNaN(result)) throw new RangeError('not an instant');
  return result;
}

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

/** 5, 15, 60 minutes, 6 and 24 hours after sentAt, then daily; pausedSeconds do not count. */
export function nextLookAt(input: { sentAt: string; now: string; pausedSeconds: number }): string {
  const { sentAt, now, pausedSeconds } = input;
  const elapsed = allowedMs({ sentAt, at: now, pausedSeconds });
  const look =
    LOOKS_MS.find((offset) => offset > elapsed) ?? (Math.floor(elapsed / DAY_MS) + 1) * DAY_MS;
  return new Date(millis(sentAt) + pausedMs(pausedSeconds) + look).toISOString();
}
