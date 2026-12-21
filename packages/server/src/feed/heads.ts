// The shared heads of the change feed (docs/design/part-06.md 2.3, 4.1 `heads.ts`): per tenant
// database, the highest transaction number each tenant wrote (`feed.ticks`), so a poll that finds
// nothing new is answered from memory with no statement on the tenant database.
//
// - `base`: the horizon of the first read (and of the read after a reset). The map holds every
//   tick at or above `base` up to the last read; a cursor below `base` is not judged from it.
// - `fresh(databaseId)` refreshes through `readFeedHeads(databaseId, horizon)` only when a poll asks
//   (no timer), at most once per `FEED_HEADS_MS`, one read at a time per database (a caller that
//   arrives during a read waits for it). A refresh keeps the higher value per tenant. A horizon
//   lower than the last one (a restore or a failover) empties the map and sets `base` again, and
//   so does a map above `FEED_HEADS_MAX` entries. A failed read leaves the memory as it was, and
//   `fresh` answers null until a read succeeds: the poll takes the database way.
// - `changedAt(tenantId)`: when this memory last saw the tenant's head rise (the clock after the
//   read), never earlier than the time `base` was set: a change before `base` is not known, so
//   every tenant counts as changed then. `since.ts` uses it to bound how long versions remembered
//   from the role and attribute caches (30 s each) may be stale.
// - The tenant's epoch, kept for `FEED_EPOCH_MS`: remembered from a database answer, or read
//   through a read transaction of the tenant when it is older.
//
// The ticks hold tenant ids and transaction numbers only, never tenant data; a memory answer
// tells a caller nothing about another tenant (`since.ts`).
import { readChanges, readFeedHeads, type TenantDb } from '@erp/db';
import { FEED_TXID_MAX } from './cursor.ts';

/** The least time between two reads of one database's heads. */
export const FEED_HEADS_MS = 1_000;
/** Above this many tenants in one database's map: `base = horizon`, the map emptied. */
export const FEED_HEADS_MAX = 50_000;
/** How long a tenant's epoch is kept. */
export const FEED_EPOCH_MS = 60_000;

/** What one read of a database's heads returns (`readFeedHeads`). */
export type FeedHeadsRead = (
  databaseId: string,
  fromTxid: bigint | null,
) => Promise<{ horizon: bigint; heads: Map<string, bigint> }>;

/** The memory of one tenant database after its last successful read. */
export interface FeedHeadsView {
  databaseId: string;
  /** The horizon of the first read (or of the read after a reset). */
  base: bigint;
  /** The horizon of the last read. */
  horizon: bigint;
  /** Tenant id to its highest tick at or above `base`. */
  heads: ReadonlyMap<string, bigint>;
  /** The clock (ms) when the last read ended. */
  readAt: number;
  /** The clock (ms) when `base` was last set. */
  baseAt: number;
  /** When the tenant's head was last seen to rise; at least `baseAt`. */
  changedAt(tenantId: string): number;
}

export interface FeedHeads {
  /** The database's memory, refreshed first when older than `FEED_HEADS_MS`; null on failure. */
  fresh(databaseId: string): Promise<FeedHeadsView | null>;
  /** The tenant's highest known tick, from memory only (no read); null when none is known. */
  headOf(tenantId: string): bigint | null;
  /** The tenant's epoch, kept for `FEED_EPOCH_MS`; read through `db` when older. */
  epochOf(databaseId: string, db: TenantDb): Promise<number>;
  /** Keeps an epoch a database answer read for the tenant. */
  rememberEpoch(databaseId: string, tenantId: string, epoch: number): void;
}

export interface FeedHeadsOptions {
  /** The clock in milliseconds; default `Date.now`. */
  now?: () => number;
  /** The read of a database's heads; default `readFeedHeads`. */
  read?: FeedHeadsRead;
  /** The map size above which it is emptied; default `FEED_HEADS_MAX`. */
  max?: number;
}

interface DatabaseMemory {
  base: bigint | null;
  horizon: bigint | null;
  heads: Map<string, bigint>;
  changed: Map<string, number>;
  epochs: Map<string, { epoch: number; at: number }>;
  baseAt: number;
  readAt: number;
  /** When the last read began; the throttle counts from it, whether it succeeded or not. */
  triedAt: number | null;
  failed: boolean;
  pending: Promise<void> | null;
}

export function createFeedHeads(options: FeedHeadsOptions = {}): FeedHeads {
  const now = options.now ?? Date.now;
  const read = options.read ?? readFeedHeads;
  const max = options.max ?? FEED_HEADS_MAX;
  const databases = new Map<string, DatabaseMemory>();

  const memoryOf = (databaseId: string): DatabaseMemory => {
    let m = databases.get(databaseId);
    if (!m) {
      m = {
        base: null,
        horizon: null,
        heads: new Map(),
        changed: new Map(),
        epochs: new Map(),
        baseAt: 0,
        readAt: 0,
        triedAt: null,
        failed: false,
        pending: null,
      };
      databases.set(databaseId, m);
    }
    return m;
  };

  /** Forgets every head and epoch and starts again from `horizon`. */
  const restart = (m: DatabaseMemory, horizon: bigint, at: number): void => {
    m.heads.clear();
    m.changed.clear();
    m.epochs.clear();
    m.base = horizon;
    m.baseAt = at;
  };

  const refresh = async (databaseId: string, m: DatabaseMemory): Promise<void> => {
    m.triedAt = now();
    try {
      const got = await read(databaseId, m.horizon);
      const at = now();
      if (m.base === null || m.horizon === null) {
        // The first read: every tick there is, `base` at its horizon.
        restart(m, got.horizon, at);
        for (const [tenantId, head] of got.heads) m.heads.set(tenantId, head);
      } else if (got.horizon < m.horizon) {
        // The database went back (a restore, a failover): nothing known holds any more.
        restart(m, got.horizon, at);
      } else {
        for (const [tenantId, head] of got.heads) {
          const known = m.heads.get(tenantId);
          if (known === undefined || head > known) {
            m.heads.set(tenantId, head);
            m.changed.set(tenantId, at);
          }
        }
      }
      m.horizon = got.horizon;
      if (m.heads.size > max) restart(m, got.horizon, at);
      m.readAt = at;
      m.failed = false;
    } catch {
      // The memory stays as it was; `fresh` answers null until a read succeeds.
      m.failed = true;
    }
  };

  /** Keeps an epoch; above `max` tenants the kept epochs are forgotten first. */
  const keepEpoch = (m: DatabaseMemory, tenantId: string, epoch: number): void => {
    if (m.epochs.size >= max && !m.epochs.has(tenantId)) m.epochs.clear();
    m.epochs.set(tenantId, { epoch, at: now() });
  };

  const viewOf = (databaseId: string, m: DatabaseMemory): FeedHeadsView | null => {
    if (m.failed || m.base === null || m.horizon === null) return null;
    const baseAt = m.baseAt;
    const changed = m.changed;
    return {
      databaseId,
      base: m.base,
      horizon: m.horizon,
      heads: m.heads,
      readAt: m.readAt,
      baseAt,
      changedAt: (tenantId) => Math.max(changed.get(tenantId) ?? baseAt, baseAt),
    };
  };

  return {
    async fresh(databaseId) {
      const m = memoryOf(databaseId);
      if (m.pending === null && (m.triedAt === null || now() - m.triedAt >= FEED_HEADS_MS)) {
        m.pending = refresh(databaseId, m).finally(() => {
          m.pending = null;
        });
      }
      if (m.pending !== null) await m.pending;
      return viewOf(databaseId, m);
    },
    headOf(tenantId) {
      let found: bigint | null = null;
      for (const m of databases.values()) {
        const head = m.heads.get(tenantId);
        if (head !== undefined && (found === null || head > found)) found = head;
      }
      return found;
    },
    async epochOf(databaseId, db) {
      const m = memoryOf(databaseId);
      const kept = m.epochs.get(db.tenantId);
      if (kept && now() - kept.at < FEED_EPOCH_MS) return kept.epoch;
      // Only the epoch and the horizon: no row is at or above the highest transaction number.
      const { epoch } = await db.read((tx) => readChanges(tx, FEED_TXID_MAX));
      keepEpoch(m, db.tenantId, epoch);
      return epoch;
    },
    rememberEpoch(databaseId, tenantId, epoch) {
      keepEpoch(memoryOf(databaseId), tenantId, epoch);
    },
  };
}

/** The process's one memory of the heads. */
export const feedHeads: FeedHeads = createFeedHeads();
