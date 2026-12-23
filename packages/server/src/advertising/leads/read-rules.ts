// From which instant a read asks, and what each answer to it does to the read
// (autobuild/SPEC.md Q41.1621 and Q41.1625). Pure: no clock, no database.
import type { LeadRule } from './rules.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
/** Once a day a read reaches this far back instead of the overlap. */
const DEEP_MINUTES = 7 * 24 * 60;
const BACKOFF_MINUTES = [1, 5, 15, 60] as const;

function instant(text: string): number {
  const at = Date.parse(text);
  if (Number.isNaN(at)) throw new Error('lead_time_unreadable');
  return at;
}
const iso = (at: number): string => new Date(at).toISOString();

export interface ReadStart {
  /** Since when this tenant holds the Page or the account; nothing older is asked for. */
  heldFrom: string;
  /** When the last complete read began (or an earlier held back time); null: never. */
  lastCompleteAt: string | null;
  /** When the last read that reached 7 days back began; null: never. */
  deepAt: string | null;
  rule: LeadRule;
  now: string;
}

export interface ReadFrom {
  from: string;
  /** This read is the daily one: its caller notes it as `deep_at`. */
  deep: boolean;
  /** What the platform no longer keeps although no complete read reached it. */
  maybeLost: { from: string; to: string } | null;
}

/**
 * The `from` of a read that begins now. It is never after the last complete read, and every day of
 * the platform that it asks for starts at or before it, so a day of 23 or 25 hours loses nothing.
 */
export function readFrom(input: ReadStart): ReadFrom {
  const now = instant(input.now);
  const held = instant(input.heldFrom);
  const last = input.lastCompleteAt === null ? null : instant(input.lastCompleteAt);
  const deep = input.deepAt === null || now - instant(input.deepAt) >= DAY_MS;
  const back = deep ? Math.max(DEEP_MINUTES, input.rule.overlapMinutes) : input.rule.overlapMinutes;
  let from = last === null ? held : Math.max(held, last - back * MINUTE_MS);
  const kept = now - input.rule.keptDays * DAY_MS;
  // What was still to be read: from the last complete read on. The overlap alone loses nothing.
  const unread = last === null ? held : Math.max(held, last);
  const maybeLost = unread < kept ? { from: iso(unread), to: iso(kept) } : null;
  from = Math.max(from, kept);
  return { from: iso(from), deep, maybeLost };
}

/** The classes of an error of a wire, as the wires name them. */
export type ReadErrorClass =
  | 'auth'
  | 'permission'
  | 'rate'
  | 'quota'
  | 'policy'
  | 'billing'
  | 'invalid'
  | 'notFound'
  | 'conflict'
  | 'transient'
  | 'unknown';

/** What became of one request of a read. */
export type ReadCame =
  /** No request left us. */
  | { kind: 'not_sent'; reason: string }
  | { kind: 'error'; class: ReadErrorClass | (string & {}) }
  /** It left and no answer came. */
  | { kind: 'lost' }
  /** Answered, but the route is no longer this tenant's: nothing of it is stored. */
  | { kind: 'route_gone' }
  /** Answered, but the Page has no proof: nothing of it is stored. */
  | { kind: 'no_proof' }
  /** The read began more than 24 hours ago. */
  | { kind: 'too_old' };

export type ReadAlarm = 'leads_no_access' | 'leads_behind';

export interface AnswerRow {
  /**
   * `keep`: the cursor stays. `error`: it stays, except where a read starts again after an error.
   * `drop`: the read's cursor is given up.
   */
  cursor: 'keep' | 'error' | 'drop';
  /** Counted as a failure of the read. */
  counted: boolean;
  /**
   * Milliseconds until the next request. `named`: the time the answer names. `failures`: 1, 5, 15,
   * then 60 minutes by the number of failures. Null: the read ends.
   */
  wait: number | 'named' | 'failures' | null;
  alarm: ReadAlarm | null;
}

const row = (
  cursor: AnswerRow['cursor'],
  counted: boolean,
  wait: AnswerRow['wait'],
  alarm: ReadAlarm | null = null,
): AnswerRow => Object.freeze({ cursor, counted, wait, alarm });

const TEN_MINUTES = 10 * MINUTE_MS;
/** The account keeps running and is looked at again every 6 hours (Q41.1625). */
const NO_ACCESS_MS = 6 * 60 * MINUTE_MS;

/**
 * The table of Q41.1621, point 6, and of Q41.1625. An error class without a row of its own is
 * `error`; a reason nobody knows is `other`, so that nothing unknown ever counts as success.
 */
export const ANSWERS = Object.freeze({
  'not_sent.paced': row('keep', false, 'named'),
  'not_sent.platform_stopped': row('keep', false, TEN_MINUTES),
  'not_sent.not_available': row('keep', false, TEN_MINUTES),
  'not_sent.feature_off': row('keep', false, TEN_MINUTES),
  'not_sent.sign_in_again': row('keep', true, NO_ACCESS_MS, 'leads_no_access'),
  // These two end the read; their alarm is raised by whoever owns the account.
  'not_sent.no_account': row('drop', false, null),
  'not_sent.wrong_account': row('drop', false, null),
  route_gone: row('drop', false, null),
  no_proof: row('drop', false, 15 * MINUTE_MS),
  lost: row('error', true, 'failures'),
  error: row('error', true, 'failures'),
  'error.rate': row('error', true, 'named'),
  'error.auth': row('error', true, NO_ACCESS_MS, 'leads_no_access'),
  'error.permission': row('error', true, NO_ACCESS_MS, 'leads_no_access'),
  too_old: row('drop', true, 'failures', 'leads_behind'),
  other: row('keep', true, 'failures'),
} satisfies Record<string, AnswerRow>);

export type AnswerName = keyof typeof ANSWERS;

function nameOf(came: ReadCame): AnswerName {
  const has = (name: string): name is AnswerName => Object.hasOwn(ANSWERS, name);
  if (came.kind === 'not_sent') {
    const name = `not_sent.${came.reason}`;
    return has(name) ? name : 'other';
  }
  if (came.kind === 'error') {
    const name = `error.${came.class}`;
    return has(name) ? name : 'error';
  }
  return has(came.kind) ? came.kind : 'other';
}

export interface ReadEffect {
  /**
   * `keep` the cursor; `drop` it: the read ends (`waitMs` null), or begins again with the same
   * `from` after the wait; `null`: the read begins again with the same `from` after an error.
   */
  cursor: 'keep' | 'drop' | null;
  counted: boolean;
  /** The count of failures after this answer. */
  failures: number;
  /** Null: the read ends. */
  waitMs: number | null;
  alarm: ReadAlarm | null;
}

/** What one answer does to a read that has `failures` failures so far. */
export function answerOf(
  came: ReadCame,
  read: { rule: LeadRule; failures: number; retryAfterMs: number | null },
): ReadEffect {
  const { cursor, counted, wait, alarm } = ANSWERS[nameOf(came)];
  const failures = read.failures + (counted ? 1 : 0);
  const restarts = cursor === 'error' && read.rule.afterError === 'restart';
  const backoff =
    (BACKOFF_MINUTES[Math.min(Math.max(failures, 1), BACKOFF_MINUTES.length) - 1] as number) *
    MINUTE_MS;
  let waitMs: number | null;
  if (wait === 'failures') waitMs = backoff;
  else if (wait === 'named') {
    const named = read.retryAfterMs !== null && read.retryAfterMs > 0 ? read.retryAfterMs : null;
    waitMs = named ?? (counted ? backoff : MINUTE_MS);
    // A read that starts again waits longer each time, also when the platform names a short time.
    if (restarts) waitMs = Math.max(waitMs, backoff);
  } else waitMs = wait;
  let after: ReadEffect['cursor'];
  if (restarts) after = null;
  else after = cursor === 'drop' ? 'drop' : 'keep';
  return { cursor: after, counted, failures, waitMs, alarm };
}
