// The speech limit of a workspace (track TAS3, autobuild/SPEC.md Q46.75). Pure and browser-safe.
// The value comes from `ctx.limits` (the plan's, then the tenant override laid over it).

/** Seconds one person may speak and be read to in one UTC day, both together. */
export const VOICE_USER_DAY_SECONDS = { key: 'voice.user_day_seconds', default: 1800 } as const;

/** The daily seconds of a person: the limit when it is a positive whole number, else the default. */
export function voiceDaySecondsOf(limits: Readonly<Record<string, number>>): number {
  const { key } = VOICE_USER_DAY_SECONDS;
  const v = Object.hasOwn(limits, key) ? limits[key] : undefined;
  return typeof v === 'number' && Number.isSafeInteger(v) && v > 0
    ? v
    : VOICE_USER_DAY_SECONDS.default;
}
