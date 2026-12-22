// T06AS10: the statement counter of `pnpm kpi:feed` (KFD3), the same wrapper as the `vi.mock` of
// packages/server/test/feed/memory.test.ts (T06AS05), for a process outside Vitest. The harness
// is started with `--import ./tools/kpi/feed-hooks.mjs`, whose resolve hook (feed-loader.mjs)
// answers every import of `@erp/db` with this module; this module imports the real entry point by
// its path, so code inside `@erp/db` (its relative imports) is not counted, as with `vi.mock`.
//
// - Each read transaction of a `TenantDb` from `getTenantDb`, and each statement in it, counts
//   for its tenant.
// - `tenantPool` is not exported by `@erp/db`, so nothing outside it calls a tenant pool directly.
// - `commitChange` counts for its tenant (a write transaction of the tenant).
// The heads' read of the feed (`readFeedHeads`, at most once a second, the whole database's
// `feed.ticks` with no tenant set) is counted apart: it is not a statement of a tenant
// (memory.test.ts says the same). Nothing of `@erp/db` itself is changed.
import type { Change, DbRole, TenantDb, TenantReadTx } from '../../packages/db/src/index.ts';
import * as real from '../../packages/db/src/index.ts';

export * from '../../packages/db/src/index.ts';

const tenants = new Map<string, number>();
const writes = new Map<string, number>();
const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);

let headsReads = 0;

/** The counts so far: read transactions and their statements, and write transactions. */
export function counted(): { statements: number; writes: number; headsReads: number } {
  let statements = 0;
  for (const v of tenants.values()) statements += v;
  let written = 0;
  for (const v of writes.values()) written += v;
  return { statements, writes: written, headsReads };
}

function countingTx(tenantId: string, tx: TenantReadTx): TenantReadTx {
  return new Proxy(tx, {
    get(target, key) {
      const value = Reflect.get(target, key) as unknown;
      if (key === 'query' && typeof value === 'function') {
        return (...args: unknown[]) => {
          add(tenants, tenantId);
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function getTenantDb(tenantId: string, role?: DbRole): TenantDb {
  // The same object (commitChange finds its connection by it), its `read` counted.
  const db = real.getTenantDb(tenantId, role);
  const read = db.read.bind(db);
  (db as { read: TenantDb['read'] }).read = (fn) => {
    add(tenants, tenantId);
    return read((tx) => fn(countingTx(tenantId, tx)));
  };
  return db;
}

/** The feed's heads read (inside `@erp/db` it reads `feed.ticks` of the whole database). */
export function readFeedHeads(
  ...args: Parameters<typeof real.readFeedHeads>
): ReturnType<typeof real.readFeedHeads> {
  headsReads += 1;
  return real.readFeedHeads(...args);
}

export function commitChange<T>(db: TenantDb, change: Change<T>): Promise<T> {
  add(writes, db.tenantId);
  return real.commitChange(db, change);
}
