// `changes.since` (docs/design/part-06.md 2.2, 2.5, 4.1 `since.ts`): what changed in the caller's
// tenant since their cursor, filtered by the caller's own rights (`filter.ts`).
//
// (1) No cursor: a read transaction gives the epoch and the horizon; the answer is a cursor at
//     that horizon and empty lists.
// (2) The reset rules of 2.2: an unreadable cursor, another database id, another epoch, a cursor
//     issued more than 13 days ago (the log keeps 14) or one whose transaction number is above the
//     horizon gives `reset: true` and a new cursor at the present horizon, empty lists. With
//     another epoch the tenant may have moved, so the new cursor names the database it is in now.
// (3) The memory answer ("nothing changed" from the shared heads, design 2.3, T06AS05) is
//     `pollChanges`, the procedure's entry: it answers before the caller's access is built and
//     calls `changesSince` (the database way) only when memory cannot answer. `changesSince` keeps
//     the seam `SinceOptions.unchanged` for its own tests; the procedure does not pass it.
// (4) Otherwise `readChanges` in a read transaction of the tenant: more rows than the reader
//     returns give `all: true` and no types; else `visibleChanges`. The new cursor is the horizon.
//
// Every answer carries `permissionsVersion` and `configVersion` (the two numbers of `me.get`) and
// `pollSeconds`. Every read is one read transaction of the tenant's own `TenantDb`
// (`getTenantDb`), so row security holds it to the caller's tenant whatever the cursor says.
import { platformApi, readChanges, type TenantDb } from '@erp/db';
import { ATTRIBUTE_CACHE_TTL_MS, ROLE_CACHE_TTL_MS } from '@erp/permissions';
import { FEED_TXID_MAX, type FeedCursor, formatCursor, parseCursor } from './cursor.ts';
import { type FeedCaller, type FeedTypeChanges, visibleChanges } from './filter.ts';
import { FEED_HEADS_MS, type FeedHeads, feedHeads } from './heads.ts';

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
  const cursorAt = (epoch: number, horizon: bigint, databaseId = caller.databaseId): string =>
    formatCursor({ databaseId, epoch, txid: horizon, issuedAt: nowS });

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
  if (read.epoch !== cursor.epoch) {
    // Right after a move the request still has the database of before (`HOST_CACHE_MS`), while the
    // read ran in the new one. A cursor with the old name would be refused at the next poll, and
    // every screen would load its lists a second time.
    const now = await platformApi().tenant_runtime(caller.db.tenantId);
    const next = cursorAt(read.epoch, read.horizon, now?.databaseId);
    return { ...base, ...empty, cursor: next, reset: true };
  }
  const next = cursorAt(read.epoch, read.horizon);
  if (cursor.txid > read.horizon) return { ...base, ...empty, cursor: next, reset: true };
  if (read.overflow) {
    return { ...base, all: true, types: [], subjects: [], cursor: next, reset: false };
  }
  const visible = await visibleChanges(read.rows, caller);
  return { ...base, ...visible, cursor: next, reset: false };
}

// ---------- (3) the memory answer (design 2.3, 4.1 `since.ts` item 3; T06AS05) ----------

/** A memory answer only for a cursor issued at most this long ago (the safety net of 2.3). */
export const FEED_MEMORY_MAX_AGE_SECONDS = 300;
/**
 * How long versions built through the role and attribute caches (30 s each) may lag a change the
 * heads saw: the database way reads roles and attributes through those caches, so versions it
 * built less than this after a change of the tenant may be the old ones.
 */
export const FEED_VERSIONS_SETTLE_MS =
  Math.max(ROLE_CACHE_TTL_MS, ATTRIBUTE_CACHE_TTL_MS) + FEED_HEADS_MS;
/** The most (tenant, user) pairs whose versions the process keeps; the oldest goes first. */
export const FEED_VERSIONS_MAX = 10_000;

/** The two versions a database answer sent a user, and when (ms) its access began to be built. */
export interface RememberedVersions {
  permissionsVersion: number;
  configVersion: number;
  at: number;
}

/** The versions each database answer sent, per tenant and user, in the process. */
export interface FeedVersions {
  get(tenantId: string, userId: string): RememberedVersions | null;
  set(tenantId: string, userId: string, versions: RememberedVersions): void;
}

export function createFeedVersions(options: { max?: number } = {}): FeedVersions {
  const max = options.max ?? FEED_VERSIONS_MAX;
  const entries = new Map<string, RememberedVersions>();
  const keyOf = (tenantId: string, userId: string) => JSON.stringify([tenantId, userId]);
  return {
    get(tenantId, userId) {
      const kept = entries.get(keyOf(tenantId, userId));
      return kept ? { ...kept } : null;
    },
    set(tenantId, userId, versions) {
      const key = keyOf(tenantId, userId);
      entries.delete(key);
      entries.set(key, { ...versions });
      while (entries.size > max) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
  };
}

/** The process's one memory of remembered versions. */
export const feedVersions: FeedVersions = createFeedVersions();

/** The caller of a poll before their access is built (the procedure's lazy access). */
export interface PollCaller {
  tenantId: string;
  userId: string;
  /** The id of the tenant's database (`ctx.tenant.databaseId`). */
  databaseId: string;
  /** The caller's tenant database (`getTenantDb(tenantId)`); read only on the database way. */
  db: TenantDb;
  /** The poll carries a preview header: always the database way, and nothing is remembered. */
  preview: boolean;
  /** The caller with their access, for the database way (`ctx.buildAccess`). */
  access: () => Promise<SinceCaller>;
}

export interface PollOptions {
  /** The clock, in milliseconds since 1970; default `Date.now`. */
  now?: () => number;
  /** Where `FEED_POLL_SECONDS` is read; default `process.env`, at call time. */
  env?: Readonly<Record<string, string | undefined>>;
  /** The heads; default the process's `feedHeads`. */
  heads?: FeedHeads;
  /** The remembered versions; default the process's `feedVersions`. */
  versions?: FeedVersions;
}

/**
 * The versions of a memory answer, or null when the poll must take the database way. Memory
 * answers only when every one of these holds: no preview header; a readable cursor of the
 * caller's database, issued at most 300 seconds ago and not in the future; versions remembered
 * for the user; the heads of the database read (no failure) with `base <= txid <= horizon`
 * (the horizon of their last read); no tick of the tenant at or above the cursor (a tenant with
 * no head counts as below); the remembered versions built at least `FEED_VERSIONS_SETTLE_MS`
 * after the tenant's last seen change, or that change less than `FEED_VERSIONS_SETTLE_MS` ago
 * (the caches' own lag); the cursor of the tenant's kept epoch. Only the epoch can cost a read
 * (once per 60 s); everything else is memory.
 */
async function fromMemory(
  caller: PollCaller,
  cursorText: string | null,
  nowMs: number,
  heads: FeedHeads,
  versions: FeedVersions,
): Promise<RememberedVersions | null> {
  if (caller.preview || cursorText === null) return null;
  const cursor = parseCursor(cursorText);
  if (cursor === null || cursor.databaseId !== caller.databaseId) return null;
  const age = Math.floor(nowMs / 1000) - cursor.issuedAt;
  if (age < 0 || age > FEED_MEMORY_MAX_AGE_SECONDS) return null;
  const remembered = versions.get(caller.tenantId, caller.userId);
  if (remembered === null) return null;
  const view = await heads.fresh(caller.databaseId);
  // A cursor above the horizon the heads last read is beyond what they can vouch for: the
  // database way answers it (with `reset: true` when it is above the database's horizon, 2.2).
  if (view === null || cursor.txid < view.base || cursor.txid > view.horizon) return null;
  const head = view.heads.get(caller.tenantId);
  if (head !== undefined && head >= cursor.txid) return null;
  const changedAt = view.changedAt(caller.tenantId);
  const settled = remembered.at - changedAt >= FEED_VERSIONS_SETTLE_MS;
  if (!settled && nowMs - changedAt >= FEED_VERSIONS_SETTLE_MS) return null;
  if ((await heads.epochOf(caller.databaseId, caller.db)) !== cursor.epoch) return null;
  return remembered;
}

/**
 * `changes.since`: a memory answer when memory knows nothing changed for the tenant since the
 * cursor (the same cursor, not renewed, `reset: false`, `all: false`, empty lists, the remembered
 * versions, `pollSeconds`), with no statement on the tenant database; otherwise the caller's
 * access is built and `changesSince` answers from the database, and its versions (without a
 * preview header) and the epoch of its cursor are remembered. A memory answer says nothing about
 * another tenant: it is the caller's own cursor and versions.
 */
export async function pollChanges(
  caller: PollCaller,
  cursorText: string | null,
  options: PollOptions = {},
): Promise<SinceAnswer> {
  const now = options.now ?? Date.now;
  const heads = options.heads ?? feedHeads;
  const versions = options.versions ?? feedVersions;
  const startedAt = now();
  const remembered = await fromMemory(caller, cursorText, startedAt, heads, versions);
  if (remembered !== null) {
    return {
      cursor: cursorText as string,
      reset: false,
      all: false,
      types: [],
      subjects: [],
      permissionsVersion: remembered.permissionsVersion,
      configVersion: remembered.configVersion,
      pollSeconds: pollSeconds(options.env),
    };
  }
  const at = now();
  const full = await caller.access();
  const answer = await changesSince(full, cursorText, {
    now,
    ...(options.env ? { env: options.env } : {}),
  });
  if (!caller.preview) {
    versions.set(caller.tenantId, caller.userId, {
      permissionsVersion: answer.permissionsVersion,
      configVersion: answer.configVersion,
      at,
    });
  }
  const issued = parseCursor(answer.cursor);
  if (issued !== null) heads.rememberEpoch(issued.databaseId, caller.tenantId, issued.epoch);
  return answer;
}
