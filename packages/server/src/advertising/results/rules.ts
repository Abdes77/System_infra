/**
 * What each platform takes, how late, and whether a second time (Q41.1713, Q41.1717). Pure: every
 * function that decides takes its instants as ISO text in UTC.
 */
import type { SentWith } from './payload.ts';
import type { ResultPlatform } from './wire-shape.ts';

export interface ResultRule {
  /** Oldest sale, in days before now. */
  maxAgeDays: number;
  /** Longest from the origin to the result, in days; null: no bound. */
  maxDaysFromOrigin: number | null;
  /** How old a target has to be before it takes a result. */
  newTargetHours: number;
  /** `each`: a target for each kind; `both`: one for both. */
  targets: 'each' | 'both';
  /** When a result that may have arrived may be sent again. Always the same target and account. */
  repeat: 'always' | 'within_40h' | 'with_msclkid' | 'never';
  /** Whether a sent result can be corrected there. */
  corrections: boolean;
}

export const RESULT_RULES: Readonly<Record<ResultPlatform, ResultRule>> = {
  google: {
    maxAgeDays: 90,
    maxDaysFromOrigin: 90,
    newTargetHours: 6,
    targets: 'each',
    repeat: 'always',
    corrections: true,
  },
  meta: {
    maxAgeDays: 6,
    maxDaysFromOrigin: null,
    newTargetHours: 0,
    targets: 'both',
    repeat: 'within_40h',
    corrections: false,
  },
  microsoft: {
    maxAgeDays: 90,
    maxDaysFromOrigin: 90,
    newTargetHours: 2,
    targets: 'each',
    repeat: 'with_msclkid',
    corrections: false,
  },
  tiktok: {
    maxAgeDays: 27,
    maxDaysFromOrigin: 28,
    newTargetHours: 0,
    targets: 'both',
    repeat: 'within_40h',
    corrections: false,
  },
  linkedin: {
    maxAgeDays: 90,
    maxDaysFromOrigin: 90,
    newTargetHours: 0,
    targets: 'each',
    repeat: 'never',
    corrections: false,
  },
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Meta and TikTok say 48. */
const REPEAT_WINDOW = 40 * HOUR;

const after = (instant: string, ms: number): string =>
  new Date(Date.parse(instant) + ms).toISOString();

/** Exactly at a bound is still young enough. An instant that cannot be read is too old. */
export function tooOld(
  platform: ResultPlatform,
  input: { at: string; originAt: string; now: string },
): boolean {
  const { maxAgeDays, maxDaysFromOrigin } = RESULT_RULES[platform];
  const at = Date.parse(input.at);
  if (!(Date.parse(input.now) - at <= maxAgeDays * DAY)) return true;
  return (
    maxDaysFromOrigin !== null && !(at - Date.parse(input.originAt) <= maxDaysFromOrigin * DAY)
  );
}

/** For a row that may have been taken. Exactly 40 hours counts as outside. */
export function mayRepeat(
  platform: ResultPlatform,
  input: {
    maybeTakenAt: string;
    now: string;
    sentWith: SentWith;
    sameTarget: boolean;
    sameAccount: boolean;
  },
): boolean {
  if (input.sameTarget !== true || input.sameAccount !== true) return false;
  switch (RESULT_RULES[platform].repeat) {
    case 'always':
      return true;
    case 'within_40h':
      return Date.parse(input.now) - Date.parse(input.maybeTakenAt) < REPEAT_WINDOW;
    case 'with_msclkid':
      return input.sentWith.clickId === 'msclkid';
    case 'never':
      return false;
  }
}

/** When a result is due: two hours after the sale, the binding's wait, and a new target's age. */
export function readyAt(
  platform: ResultPlatform,
  input: {
    at: string;
    originAt: string;
    waitMinutesAfterClick: number | null;
    targetMadeAt: string | null;
  },
): string {
  const { at, originAt, waitMinutesAfterClick, targetMadeAt } = input;
  const instants = [Date.parse(at) + 2 * HOUR];
  if (waitMinutesAfterClick !== null) {
    instants.push(Date.parse(originAt) + waitMinutesAfterClick * MINUTE);
  }
  if (targetMadeAt !== null) {
    instants.push(Date.parse(targetMadeAt) + RESULT_RULES[platform].newTargetHours * HOUR);
  }
  return new Date(Math.max(...instants)).toISOString();
}

export type WaitReason = 'billing' | 'account' | 'target' | 'order' | 'transient';

/** Hours until the next look, the first one first; the last one repeats. */
const LOOKS: Readonly<Record<WaitReason, readonly number[]>> = {
  billing: [24],
  account: [1, 6, 24],
  target: [1],
  order: [1],
  transient: [1, 1, 6, 12, 24],
};

/** `looks`: how many looks there were before, 0 for the first. */
export function nextLook(reason: WaitReason, looks: number, now: string): string {
  const hours = LOOKS[reason];
  return after(now, (hours[Math.min(looks, hours.length - 1)] ?? 24) * HOUR);
}

/** `attempt`: how many counted claims the row had, this one included: 1 → 5 minutes, 2 → 1 hour, 3 → 6, then 12. */
export function doubtUntil(attempt: number, now: string): string {
  const waits = [5 * MINUTE, HOUR, 6 * HOUR, 12 * HOUR];
  return after(now, waits[Math.min(Math.max(attempt, 1), waits.length) - 1] ?? 12 * HOUR);
}
