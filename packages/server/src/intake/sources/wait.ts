// How long to wait after the vendor refused (docs/design/part-40-sources.md S6). Pure: the time
// comes in as an argument, and the spread is computed from the arguments.
import type { SourceErrorCode } from './define.ts';

/** Seconds after the first refusal, the second and so on; the last one repeats. */
const STEPS = [30, 60, 120, 240, 480] as const;
const LAST_STEP = 900;
const HOUR = 3_600;
const DAY = 86_400;

export type NextWait =
  | { again: true; afterSeconds: number; code: SourceErrorCode }
  | { again: false; code: SourceErrorCode };

/** FNV-1a, 32 bits. */
function hashOf(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return hash >>> 0;
}

/**
 * What to do after a refusal. `code` is the refusal's own code, `tries` counts the refusals so far,
 * this one included, and `firstRefusedAt` (ISO) is the time of the first of them.
 *
 * `rate_limited` and `unavailable` are tried again after 30, 60, 120, 240, 480 and then 900 s, from
 * one hour on every hour, and stop after 24 hours; from the hour on `rate_limited` is
 * `quota_spent`. Every other code stops at once. Up to a tenth is added to each wait, so that
 * connections refused together do not return together.
 */
export function nextWait(
  code: SourceErrorCode,
  tries: number,
  firstRefusedAt: string,
  now: Date,
): NextWait {
  if (code !== 'rate_limited' && code !== 'unavailable') return { again: false, code };
  const elapsed = (now.getTime() - Date.parse(firstRefusedAt)) / 1_000;
  // Without a readable first time nothing would ever end the waiting.
  if (Number.isNaN(elapsed)) return { again: false, code };
  const late = elapsed >= HOUR;
  const said = late && code === 'rate_limited' ? 'quota_spent' : code;
  if (elapsed >= DAY) return { again: false, code: said };
  const step = late ? HOUR : (STEPS[Math.max(tries, 1) - 1] ?? LAST_STEP);
  const spread = hashOf(`${firstRefusedAt} ${tries} ${now.getTime()}`) % (step / 10 + 1);
  return { again: true, afterSeconds: step + spread, code: said };
}
