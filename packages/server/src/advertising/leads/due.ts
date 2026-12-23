// When the next read of a form or an account is due (autobuild/SPEC.md Q41.1620). Pure: no clock,
// no database. Every time is ISO text in UTC and is compared as an instant, never as text.
import { createHash } from 'node:crypto';
import type { LeadRule } from './rules.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** "While a campaign is active or was in the last 7 days"; also how long a missed bell counts. */
const RECENT_MS = 7 * DAY_MS;
const WITH_BELLS_MINUTES = 60;
const QUIET_MINUTES = 6 * 60;
/** After a bell: at once, then this long after it while the expected lead is missing. */
const AFTER_BELL_MINUTES = [0, 1, 5, 15] as const;
/** A read this long after a lead's time should have been preceded by its bell. */
const BELL_DUE_MS = 10 * MINUTE_MS;
const EARLIER_SHARE = 0.1;

/** What is known of the bells of the Page or form a read covers. */
export interface ReadBells {
  /** The Page is subscribed, or the form was made with a notification. */
  subscribed: boolean;
  missedBellAt: string | null;
  /** The last bell. */
  belledAt: string | null;
  /** When the last read began; null before the first one. */
  readBegan: string | null;
}

export interface NextRead {
  rule: LeadRule;
  /** `pollMinutes` of the platform's binding, where it has one. */
  bindingMinutes: number | null;
  /** The last instant a campaign of the account was active (`now` while one is); null: never. */
  campaignActiveAt: string | null;
  /** Null where nothing is subscribed. */
  bells: ReadBells | null;
  /** The instant of the bell of each expected lead that no read has found yet. */
  expected: readonly string[];
  /** Spreads reads that would fall together: any stable name of the read. */
  key: string;
  now: string;
}

function instant(text: string): number {
  const at = Date.parse(text);
  if (Number.isNaN(at)) throw new Error('lead_time_unreadable');
  return at;
}

/** A number from 0 up to but not 1 that is always the same for one key. */
function share(key: string): number {
  return createHash('sha256').update(key).digest().readUInt32BE(0) / 2 ** 32;
}

/**
 * The instant of the next read. The poll interval is brought forward by up to 10 % by the key and
 * never put back. The reads a bell asks for are not moved: one a little before its step would not
 * count for that step and be made twice.
 */
export function nextReadAt(input: NextRead): string {
  const { rule, bells } = input;
  const now = instant(input.now);
  const poll = Math.max(rule.pollMinutes, input.bindingMinutes ?? 0);
  const active =
    input.campaignActiveAt !== null && now - instant(input.campaignActiveAt) <= RECENT_MS;
  const bellsWork =
    rule.bell !== null &&
    bells !== null &&
    bells.subscribed &&
    (bells.missedBellAt === null || now - instant(bells.missedBellAt) > RECENT_MS);
  // A binding that asks for fewer reads than the bells or the quiet time would give is obeyed.
  let minutes = poll;
  if (!active) minutes = Math.max(poll, QUIET_MINUTES);
  else if (bellsWork) minutes = Math.max(poll, WITH_BELLS_MINUTES);
  const interval = minutes * MINUTE_MS;
  let next = now + interval - Math.floor(interval * EARLIER_SHARE * share(input.key));

  if (rule.bell !== null && bells !== null) {
    const began = bells.readBegan === null ? null : instant(bells.readBegan);
    // A bell that rang while the last read ran, or before any: that read may not have seen it.
    if (bells.belledAt !== null && (began === null || instant(bells.belledAt) >= began)) next = now;
    // Only where the bell's ids are the list's is a lead expected by its id.
    if (rule.bellIdsEqual) {
      for (const bellAt of input.expected) {
        const rang = instant(bellAt);
        const step = AFTER_BELL_MINUTES.map((m) => rang + m * MINUTE_MS).find(
          (at) => began === null || at > began,
        );
        if (step !== undefined) next = Math.min(next, Math.max(now, step));
      }
    }
  }
  return new Date(next).toISOString();
}

/**
 * Whether a lead that a read finds as new should have been announced and was not: the read began 10
 * minutes or more after the lead's time, and no bell of its Page or form came since that time.
 */
export function missedBell(input: {
  /** The lead's own time. */
  at: string;
  readBegan: string;
  /** The last bell of the lead's Page or form; null: none yet. */
  bellAt: string | null;
}): boolean {
  const at = instant(input.at);
  if (instant(input.readBegan) - at < BELL_DUE_MS) return false;
  return input.bellAt === null || instant(input.bellAt) < at;
}
