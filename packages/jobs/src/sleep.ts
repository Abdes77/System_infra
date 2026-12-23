// When a dedicated database may sleep (docs/design/part-30.md 2.15, autobuild/SPEC.md Q30.42).
// First the rule, pure: its caller holds the clock, asks the database for its next work
// (`Queue.nextWork`) and the platform for the time the database was last written to
// (`touched_at`), and stops querying the database while it sleeps. Every time is in milliseconds
// of the caller's clock, but for the touch of `Asleep`, which is another machine's.
//
// Then the two things about it that stand on the platform, as job cursors (TS6CS09a): the switch
// `jobs.sleep`, with which an operator allows sleeping, and one note per sleeping database,
// `jobs.sleep:<kind>:<id>`, which tells the other processes to leave it alone. The client role can
// write any cursor, so neither is trusted: what is missing or malformed means awake.
import { type DbRole, platformApi } from '@erp/db';
import type { QueueDatabase } from '@erp/db/queue';
import type { ServingKind } from './lane.ts';

/** A database is asked for its next work once nothing happened on it for this long. */
export const IDLE_AFTER_MS = 600_000;
/** The shortest sleep: a host suspends after 5 minutes without a query, so less saves nothing. */
export const MIN_SLEEP_MS = 300_000;
/**
 * The longest sleep: a lost touch delays a job by an hour at most, and the hourly loops of the
 * platform wake the database anyway.
 */
export const MAX_SLEEP_MS = 3_600_000;
/** A database that may not sleep yet is not asked again sooner than this. */
export const ASK_AGAIN_MS = 60_000;

/** Whether a database whose last activity was at `activeAt` may be asked for its next work. */
export function mayAsk(now: number, activeAt: number): boolean {
  return now - activeAt >= IDLE_AFTER_MS;
}

/** What `mayWaitDue` reads: the lane, and the one schedule it is asked for. */
export interface MayWaitTimes {
  /** When the lane of the database opened (again after each sleep). */
  openedAt: number;
  /** When the last new touch was seen; null when none was. */
  touchedAt: number | null;
  /**
   * When this schedule was last really claimed, that is returned by `claimSchedules`; null when it
   * never was. A turn in which it was allowed but not due yet changes nothing.
   */
  claimedAt: number | null;
}

/**
 * Whether one schedule with `mayWait` may be claimed now: it was not claimed since the lane
 * opened, nor since the last new touch was seen, nor for `MAX_SLEEP_MS`. Each schedule is asked for
 * by itself, with its own `claimedAt`: a common one would let `records.index.fill`, whose period
 * is the longest sleep, lose its turn to the others after every wake. A claim at the very time of
 * the opening or the touch counts as one after it.
 */
export function mayWaitDue(now: number, times: MayWaitTimes): boolean {
  const { openedAt, touchedAt, claimedAt } = times;
  if (claimedAt === null || claimedAt < openedAt) return true;
  if (touchedAt !== null && claimedAt < touchedAt) return true;
  return now - claimedAt >= MAX_SLEEP_MS;
}

/** Why a sleep ends by its time: the next work is due, or the longest sleep is over. */
export type SleepReason = 'due' | 'check';

export type SleepDecision =
  | { sleep: true; until: number; reason: SleepReason }
  | { sleep: false; askAt: number };

/**
 * Whether the database sleeps now, given what `Queue.nextWork` answered: until its next work or for
 * `MAX_SLEEP_MS`, whichever is earlier. Work less than `MIN_SLEEP_MS` away keeps it awake, and so
 * does an answer that is no number; it is asked again when that work is due, but not sooner than
 * `ASK_AGAIN_MS`.
 */
export function decideSleep(now: number, nextInMs: number | null): SleepDecision {
  if (nextInMs === null || nextInMs > MAX_SLEEP_MS) {
    return { sleep: true, until: now + MAX_SLEEP_MS, reason: 'check' };
  }
  if (nextInMs >= MIN_SLEEP_MS) return { sleep: true, until: now + nextInMs, reason: 'due' };
  return {
    sleep: false,
    askAt: now + (nextInMs > ASK_AGAIN_MS ? nextInMs : ASK_AGAIN_MS),
  };
}

/**
 * A database's `touched_at` as the platform gives it, in a form `===` compares (a `Date` is not:
 * pass its `getTime()`); null when it was never touched.
 */
export type Touch = string | number | null;

/** A sleeping database. */
export interface Asleep {
  until: number;
  reason: SleepReason;
  /** The touch as it was read before the next work was asked for. */
  touchedAt: Touch;
}

/**
 * Why a sleeping database wakes now, or null while it sleeps on. A touch that differs from the one
 * seen before the next work was read wakes it, older or newer: the two are compared for equality
 * only, never with this machine's clock.
 */
export function wakeReason(
  now: number,
  asleep: Asleep,
  touchedAt: Touch,
): 'touched' | SleepReason | null {
  if (touchedAt !== asleep.touchedAt) return 'touched';
  return now >= asleep.until ? asleep.reason : null;
}

/** The platform's job cursor of the switch; JSON as `SleepSwitch`. */
export const SLEEP_SWITCH_CURSOR = 'jobs.sleep';

/** Which databases may sleep: with `all` on every dedicated one, but for the ids in `off`. */
export interface SleepSwitch {
  all: 'on' | 'off';
  off: string[];
}

/** The object a cursor holds as JSON; null when there is none. */
function objectOf(cursor: string | null): Record<string, unknown> | null {
  if (cursor === null) return null;
  try {
    const value: unknown = JSON.parse(cursor);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The switch as it stands; off when it is missing or malformed. Rejects when the platform fails. */
export async function readSleepSwitch(role?: DbRole): Promise<SleepSwitch> {
  const value = objectOf(await platformApi(role).job_cursor_get(SLEEP_SWITCH_CURSOR));
  const off = value?.off;
  if (value?.all !== 'on' || !Array.isArray(off) || !off.every((id) => typeof id === 'string')) {
    return { all: 'off', off: [] };
  }
  return { all: 'on', off: off.map((id) => id.toLowerCase()) };
}

/** Whether a database may sleep: of kind `dedicated`, and not switched off. */
export function sleepAllowed(
  database: Pick<QueueDatabase, 'id' | 'kind'>,
  { all, off }: SleepSwitch,
): boolean {
  return database.kind === 'dedicated' && all === 'on' && !off.includes(database.id.toLowerCase());
}

/** What a process notes on the platform about a database it put to sleep; times in milliseconds. */
export interface SleepNote extends Asleep {
  /** The id of the worker that keeps the watch. */
  worker: string;
  /** When the database fell asleep. */
  since: number;
  touchedAt: number | null;
  /** When the last activity on the database was. */
  idleSince: number;
  /** The open rows of `jobs.failures` when it fell asleep. */
  openFailures: number;
}

/** The job cursor of the note about one database, for the worker of `kind`. */
export const sleepCursor = (kind: ServingKind, databaseId: string): string =>
  `${SLEEP_SWITCH_CURSOR}:${kind}:${databaseId}`;

/** The note about a database; null when there is none or it is not one. Rejects as the platform. */
export async function readSleepNote(
  kind: ServingKind,
  databaseId: string,
  role?: DbRole,
): Promise<SleepNote | null> {
  const value = objectOf(await platformApi(role).job_cursor_get(sleepCursor(kind, databaseId)));
  if (!value) return null;
  const { worker, since, until, touchedAt, reason, idleSince, openFailures } = value;
  if (typeof worker !== 'string' || (reason !== 'due' && reason !== 'check')) return null;
  if (!Number.isFinite(since) || !Number.isFinite(until) || !Number.isFinite(idleSince))
    return null;
  if (!Number.isFinite(openFailures)) return null;
  if (touchedAt !== null && !Number.isFinite(touchedAt)) return null;
  return { worker, since, until, touchedAt, reason, idleSince, openFailures } as SleepNote;
}

/** Writes the note about a database, or clears it (null). */
export async function writeSleepNote(
  kind: ServingKind,
  databaseId: string,
  note: SleepNote | null,
  role?: DbRole,
): Promise<void> {
  const cursor = note === null ? '' : JSON.stringify(note);
  await platformApi(role).job_cursor_set(sleepCursor(kind, databaseId), cursor);
}

/** How far a note's start may lie ahead of the reader's clock: two machines never agree exactly. */
const CLOCK_SLACK_MS = 60_000;

/**
 * Whether a note says that the database sleeps now. Any doubt means awake: a database that is not
 * dedicated, no note, a time that has passed, another touch than the note's, a start in the future,
 * or an end later than the rule allows, so that a wrong note keeps no database asleep for longer
 * than `MAX_SLEEP_MS`.
 */
export function isAsleep(
  note: SleepNote | null,
  now: { kind: QueueDatabase['kind']; touchedAt: Touch; now: number },
): boolean {
  if (now.kind !== 'dedicated' || note === null) return false;
  if (note.since > now.now + CLOCK_SLACK_MS) return false;
  if (note.until > note.since + MAX_SLEEP_MS || note.until > now.now + MAX_SLEEP_MS) return false;
  return wakeReason(now.now, note, now.touchedAt) === null;
}
