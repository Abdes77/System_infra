// The back-off of a send that got no answer, and the pause after a `wait` answer
// (docs/design/part-21.md 2.12). One definition: the queue stores `nextAttemptAt` with it
// (`settle`), and the replayer never sleeps longer than its last step (T21AS08).

/** Back-off of the 1st, 2nd, 3rd, 4th and every later attempt (design 2.12). */
export const BACKOFF_MS: readonly number[] = Object.freeze([
  5_000, 15_000, 30_000, 60_000, 120_000,
]);

/** Pause after a `wait` answer (design 2.12). */
export const WAIT_MS = 60_000;

/** The longest the engine ever waits before it looks again: the last step with its +10 %. */
export const LONGEST_WAIT_MS = Math.round((BACKOFF_MS[BACKOFF_MS.length - 1] as number) * 1.1);

/**
 * The delay before attempt `attempts + 1` after `attempts` sends without an answer: 5, 15, 30, 60,
 * then 120 seconds, each ±10 % by `random` (a value in [0, 1); anything else is clamped into it,
 * so a faulty `random` never schedules beyond `LONGEST_WAIT_MS`).
 */
export function retryDelay(attempts: number, random: () => number): number {
  const count = Number.isFinite(attempts) ? Math.max(1, Math.floor(attempts)) : 1;
  const step = BACKOFF_MS[Math.min(count, BACKOFF_MS.length) - 1] as number;
  const drawn = random();
  const unit = Number.isFinite(drawn) ? Math.min(1, Math.max(0, drawn)) : 0.5;
  return Math.round(step * (0.9 + 0.2 * unit));
}
