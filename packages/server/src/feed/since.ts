// `changes.since` (docs/design/part-06.md 2.2, 2.5, 4.1 `since.ts`): what changed in the caller's
// tenant since their cursor, filtered by the caller's own rights (`filter.ts`).
//
// (1) No cursor: a read transaction gives the epoch and the horizon; the answer is a cursor at
//     that horizon and empty lists.
// (2) The reset rules of 2.2: an unreadable cursor, another database id, another epoch, a cursor
//     issued more than 13 days ago (the log keeps 14) or one whose transaction number is above the
//     horizon gives `reset: true` and a new cursor at the present horizon, empty lists.
// (3) The memory answer ("nothing changed" from the shared heads, design 2.3) is T06AS05's: the
//     seam is `SinceOptions.unchanged`, called only for a cursor that passed the checks that need
//     no database read; nothing in this step passes it.
// (4) Otherwise `readChanges` in a read transaction of the tenant: more rows than the reader
//     returns give `all: true` and no types; else `visibleChanges`. The new cursor is the horizon.
//
// Every answer carries `permissionsVersion` and `configVersion` (the two numbers of `me.get`) and
// `pollSeconds`. Every read is one read transaction of the tenant's own `TenantDb`
// (`getTenantDb`), so row security holds it to the caller's tenant whatever the cursor says.
import { readChanges, type TenantDb } from '@erp/db';
import { FEED_TXID_MAX, type FeedCursor, formatCursor, parseCursor } from './cursor.ts';
import { type FeedCaller, type FeedTypeChanges, visibleChanges } from './filter.ts';

/** A cursor issued longer ago than this is refused (`reset`): the log keeps 14 days. */
export const FEED_CURSOR_MAX_AGE_SECONDS = 13 * 24 * 60 * 60;
/** The least and default number of seconds between two polls. */
export const FEED_POLL_SECONDS_MIN = 15;

export interface SinceCaller extends FeedCaller {
  /** The caller's tenant database (`getTenantDb(tenantId)`). */
  db: TenantDb;
  /** The id of the tenant's database (`ctx.tenant.databaseId`). */
  databaseId: string;
  /** What `me.get` answers as `permissionsVersion`. */
  permissionsVersion: number;
  /** What `me.get` answers as `configVersion`. */
  configVersion: number;
}

export interface SinceAnswer {
  cursor: string;
  reset: boolean;
  all: boolean;
  types: FeedTypeChanges[];
  subjects: string[];
  permissionsVersion: number;
  configVersion: number;
  pollSeconds: number;
}

export interface SinceOptions {
  /** The clock, in milliseconds since 1970; default `Date.now`. */
  now?: () => number;
  /** Where `FEED_POLL_SECONDS` is read; default `process.env`, at call time. */
  env?: Readonly<Record<string, string | undefined>>;
  /**
   * Step (3), T06AS05's: true when memory knows that nothing changed for the tenant since the
   * cursor; the answer is then the same cursor and empty lists, without a database read.
   */
  unchanged?: (cursor: FeedCursor, nowSeconds: number) => boolean;
}

/** `max(15, FEED_POLL_SECONDS)`; an unset or unreadable value gives 15. */
export function pollSeconds(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const text = env.FEED_POLL_SECONDS?.trim() ?? '';
  if (!/^[0-9]{1,9}$/.test(text)) return FEED_POLL_SECONDS_MIN;
  return Math.max(FEED_POLL_SECONDS_MIN, Number(text));
}

/** The reasons of 2.2 a cursor is refused before anything is read. */
function refusedBeforeRead(cursor: FeedCursor | null, caller: SinceCaller, nowS: number): boolean {
  return (
    cursor === null ||
    cursor.databaseId !== caller.databaseId ||
    nowS - cursor.issuedAt > FEED_CURSOR_MAX_AGE_SECONDS
  );
}

/** What changed for the caller since `cursorText` (null: the first poll). */
export async function changesSince(
  caller: SinceCaller,
  cursorText: string | null,
  options: SinceOptions = {},
): Promise<SinceAnswer> {
  const nowS = Math.floor((options.now ?? Date.now)() / 1000);
  const base = {
    permissionsVersion: caller.permissionsVersion,
    configVersion: caller.configVersion,
    pollSeconds: pollSeconds(options.env),
  };
  const empty = { all: false, types: [], subjects: [] };
  const cursorAt = (epoch: number, horizon: bigint): string =>
    formatCursor({ databaseId: caller.databaseId, epoch, txid: horizon, issuedAt: nowS });

  const cursor = cursorText === null ? null : parseCursor(cursorText);
  if (cursor === null || refusedBeforeRead(cursor, caller, nowS)) {
    // (1) and the first reset rules: only the epoch and the horizon are read. Rows from the
    // highest possible transaction number on are none.
    const at = await caller.db.read((tx) => readChanges(tx, FEED_TXID_MAX));
    return {
      ...base,
      ...empty,
      cursor: cursorAt(at.epoch, at.horizon),
      reset: cursorText !== null,
    };
  }

  // (3) T06AS05's memory answer.
  if (options.unchanged?.(cursor, nowS)) {
    return { ...base, ...empty, cursor: cursorText as string, reset: false };
  }

  // (4) One read transaction: the epoch, the horizon, then the rows from the cursor's number on.
  // A cursor of another epoch or ahead of the horizon is a reset (2); its rows are not used.
  const read = await caller.db.read((tx) => readChanges(tx, cursor.txid));
  const next = cursorAt(read.epoch, read.horizon);
  if (read.epoch !== cursor.epoch || cursor.txid > read.horizon) {
    return { ...base, ...empty, cursor: next, reset: true };
  }
  if (read.overflow) {
    return { ...base, all: true, types: [], subjects: [], cursor: next, reset: false };
  }
  const visible = await visibleChanges(read.rows, caller);
  return { ...base, ...visible, cursor: next, reset: false };
}
