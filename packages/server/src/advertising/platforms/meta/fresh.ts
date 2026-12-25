// How long a reading of what stands at Meta may be acted on (Q41.1547, 2).
import { z } from 'zod';

const MAX_AGE_MS = 60_000;
const instant = z.iso.datetime();

function millis(value: string): number {
  if (!instant.safeParse(value).success) throw new TypeError('not_an_instant');
  return Date.parse(value);
}

/** True while the reading is under 60 seconds old. One from the future proves nothing. */
export function isFresh(readAt: string, now: string): boolean {
  const age = millis(now) - millis(readAt);
  return age >= 0 && age < MAX_AGE_MS;
}
