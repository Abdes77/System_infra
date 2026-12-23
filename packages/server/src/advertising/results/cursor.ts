// Where the scan of the change feed goes on, what a gap costs, and how the full pass after it moves
// (Q41.1705). No I/O: the caller reads the feed, the settings row and the pages of records.
// Transaction numbers travel as text or `bigint`, never as a JavaScript number.
import { msOf } from './moment.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
/** The feed is kept for 14 days. */
const GAP_AFTER_MS = 13 * DAY_MS;
const BUSY_WAIT_S = 3600;
const QUIET_WAIT_S = 21_600;
/** The most records one full pass lists. */
export const PASS_LIMIT = 10_000;

/** The columns of the settings row that say where the feed was left, and what the database says now. */
export interface FeedState {
  /** Null before the first run. */
  feed_cursor: string | null;
  feed_epoch: number | null;
  /** The instant up to which the feed was read. */
  checked_at: string | null;
  /** The tenant's epoch now (`readChanges`). */
  epoch: number;
  /** The horizon now (`readChanges`). */
  horizon: string | bigint;
}

export type GapCause = 'expired' | 'epoch' | 'above';

export type Start =
  | { kind: 'first' }
  | { kind: 'go'; from: string }
  | { kind: 'gap'; why: GapCause };

export function startOf(state: FeedState, now: string): Start {
  if (state.feed_cursor === null) return { kind: 'first' };
  if (state.checked_at === null || msOf(now) - msOf(state.checked_at) > GAP_AFTER_MS) {
    return { kind: 'gap', why: 'expired' };
  }
  if (state.epoch !== state.feed_epoch) return { kind: 'gap', why: 'epoch' };
  if (BigInt(state.feed_cursor) > BigInt(state.horizon)) return { kind: 'gap', why: 'above' };
  return { kind: 'go', from: state.feed_cursor };
}

/** What of a `FeedRead` decides the next cursor. */
export interface ReadShape {
  horizon: string | bigint;
  /** By transaction number. */
  rows: readonly { txid: string | bigint }[];
  overflow: boolean;
}

export interface AfterRead {
  /** The cursor to store. */
  next: string;
  /** Rows were left: read again from `next`. */
  more: boolean;
  /** One transaction fills the read, so rows of it cannot be reached: a gap. Ask this before `more`. */
  stuck: boolean;
}

export function afterRead(read: ReadShape, from: string | bigint): AfterRead {
  if (!read.overflow) return { next: String(read.horizon), more: false, stuck: false };
  const last = read.rows.at(-1);
  if (last === undefined) return { next: String(from), more: true, stuck: true };
  return { next: String(last.txid), more: true, stuck: BigInt(last.txid) === BigInt(from) };
}

/** `ads_result_settings.pass_cursor`: a full pass that has not ended. */
export interface PassCursor {
  /** `binding`: a new binding, which looks at every sale. */
  cause: 'gap' | 'binding';
  /** A record not updated since is passed over (cause `gap`). */
  since: string;
  /** Of the record list; null: from the start. */
  cursor: string | null;
  /** How many records the pass has listed. */
  count: number;
}

/**
 * A pass from the start. Over one that has not ended it keeps the earlier `since`, and the cause
 * `binding` stays.
 */
export function beginPass(
  cause: PassCursor['cause'],
  since: string,
  unfinished: PassCursor | null,
): PassCursor {
  const earlier = unfinished !== null && msOf(unfinished.since) < msOf(since);
  return {
    cause: unfinished?.cause === 'binding' ? 'binding' : cause,
    since: earlier ? unfinished.since : since,
    cursor: null,
    count: 0,
  };
}

/** The columns of the settings row a gap changes, to be stored in one piece. */
export interface GapSettings {
  feed_cursor: string;
  feed_epoch: number;
  checked_at: string;
  people_done: false;
  people_cursor: null;
  pass_cursor: PassCursor;
}

export function onGap(
  state: FeedState & { pass_cursor: PassCursor | null },
  // Every cause costs the same: it is named for the caller, who raises the alarm with it.
  _why: GapCause | 'stuck',
  now: string,
): GapSettings {
  return {
    feed_cursor: String(state.horizon),
    feed_epoch: state.epoch,
    checked_at: now,
    people_done: false,
    people_cursor: null,
    // Without an instant from before the gap, nothing may be passed over.
    pass_cursor: beginPass('gap', state.checked_at ?? new Date(0).toISOString(), state.pass_cursor),
  };
}

/** The seconds until the next scan: an hour after a change, else doubling up to six hours. */
export function nextScan(waitS: number | null, sawChange: boolean): number {
  if (sawChange) return BUSY_WAIT_S;
  return Math.min(QUIET_WAIT_S, Math.max(BUSY_WAIT_S, 2 * (waitS ?? 0)));
}

/** A page of sales by `createdAt`, newest first, 200 at most. */
export interface PassPage {
  records: readonly { id: string; createdAt: string; updatedAt: string }[];
  /** Null or absent: no further page. */
  nextCursor?: string | null;
}

export interface PassStep {
  /** The ids of the page that are looked at. */
  look: string[];
  /** The `pass_cursor` to store; null when the pass has ended. */
  next: PassCursor | null;
  /** `cut`: the limit was reached and there are more records. */
  end: 'all' | 'cut' | null;
}

export function afterPass(pass: PassCursor, page: PassPage): PassStep {
  const listed = page.records.slice(0, Math.max(0, PASS_LIMIT - pass.count));
  const count = pass.count + listed.length;
  const since = msOf(pass.since);
  // The age of a record ends nothing: only what did not change since `since` is passed over.
  const look = listed
    .filter((record) => pass.cause === 'binding' || msOf(record.updatedAt) >= since)
    .map((record) => record.id);
  const nextCursor = page.nextCursor ?? null;
  const left = listed.length < page.records.length || nextCursor !== null;
  if (!left) return { look, next: null, end: 'all' };
  if (count >= PASS_LIMIT) return { look, next: null, end: 'cut' };
  return { look, next: { ...pass, cursor: nextCursor, count }, end: null };
}
