// T06AS03: the reader, the expiry and the epoch of the change feed (docs/design/part-06.md 2.2,
// 2.4, 4.1 "packages/db"). A poll returns the rows with `cursor <= txid < horizon` and the new
// cursor `horizon`, so nothing is skipped and nothing is delivered twice, even when writers commit
// out of order. The horizon is the lowest running transaction of the whole database, so another
// test file's open transaction holds it back: a case that asserts what a poll returns after a
// commit waits with `waitForHorizonPast` or `pollUntil` and names its own limit. `feed.ticks` and
// the change-log parts are shared by every tenant and file of the run: a case reads only its own
// tenants' rows. The case of the expiry has a database of its own (feed-copy.ts).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Row, SqlRunner, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  bumpFeedEpoch,
  configuredDatabaseIds,
  expireFeed,
  FEED_ROW_LIMIT,
  type FeedRead,
  getTenantDb,
  readChanges,
  readFeedHeads,
} from '../src/index.ts';
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE } from '../src/logs.ts';
import {
  createTestTenant,
  HORIZON_CASE_MS,
  HORIZON_MS,
  pollUntil,
  purgeTenant,
  tenantDatabases,
  waitForHorizonPast,
  withConn,
} from '../src/testing.ts';
import { SCRATCH_TIMEOUT_MS } from './dated/scratch.ts';
import { type FeedCopy, feedCopies } from './feed-copy.ts';
import { type HeldConn, heldConn } from './held-conn.ts';

const TYPE = newId();
const copies = feedCopies('erp_feedread_');
const tenants: string[] = [];
let a: TestTenant;
let b: TestTenant;
let reader: HeldConn;

beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
  tenants.push(a.tenantId, b.tenantId);
  reader = heldConn('admin', a.target);
});
afterAll(async () => {
  reader.close();
  for (const id of tenants) await purgeTenant(id);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function freshTenant(): Promise<TestTenant> {
  const t = await createTestTenant();
  tenants.push(t.tenantId);
  return t;
}

/** One poll of `tenantId` from `from`, in a read transaction of the client role. */
function poll(tenantId: string, from: bigint): Promise<FeedRead> {
  return getTenantDb(tenantId, 'client').read((tx) => readChanges(tx, from));
}

const recordIds = (read: FeedRead): (string | null)[] => read.rows.map((r) => r.recordId);

/**
 * Inserts `n` record rows of `tenantId` into the change log on `conn`, inside the transaction the
 * caller opened: resolves to the transaction's number and the record ids.
 */
async function insertRows(
  conn: SqlRunner,
  tenantId: string,
  n: number,
): Promise<{ txid: bigint; ids: string[] }> {
  await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
  const rows = Array.from({ length: n }, () => ({ id: newId(), record_id: newId() }));
  await conn.query(
    `insert into tenant.change_log (tenant_id, id, type_id, record_id, kind, version)
      select $1::uuid, r.id, $2::uuid, r.record_id, 'created', 1
      from jsonb_to_recordset($3::jsonb) as r(id uuid, record_id uuid)`,
    [tenantId, TYPE, JSON.stringify(rows)],
  );
  const [row] = await conn.query<Row>(`select pg_current_xact_id()::text as txid`);
  return { txid: BigInt(String(row?.txid)), ids: rows.map((r) => r.record_id) };
}

/** Commits `n` rows of `tenantId` as the client role; resolves to the number and the ids. */
function commitRows(tenant: TestTenant, n: number): Promise<{ txid: bigint; ids: string[] }> {
  return withConn('client', tenant.target, async (conn) => {
    await conn.query('begin');
    const made = await insertRows(conn, tenant.tenantId, n);
    await conn.query('commit');
    return made;
  });
}

/** Statements in one rolled-back transaction of `tenantId` on the held admin connection. */
function asTenant<T>(tenantId: string, fn: (q: SqlRunner) => Promise<T>): Promise<T> {
  return reader.run(async (q) => {
    await q.query('begin');
    try {
      await q.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return await fn(q);
    } finally {
      await q.query('rollback');
    }
  });
}

describe('readChanges', () => {
  it('returns nothing new for a cursor at the returned horizon', async () => {
    const first = await poll(a.tenantId, 0n);
    expect(typeof first.horizon).toBe('bigint');
    expect(first.horizon > 0n).toBe(true);
    const second = await poll(a.tenantId, first.horizon);
    expect(second.rows).toEqual([]);
    expect(second.overflow).toBe(false);
    expect(second.horizon >= first.horizon).toBe(true);
  });

  it('orders the rows by the number of their transaction, not by its text', async () => {
    const t = await freshTenant();
    const numbers = [9n, 10n, 99n, 100n];
    const ids = numbers.map(() => newId());
    await withConn('client', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      // Written in another order than read, under numbers that sort otherwise as text.
      for (const at of [3, 0, 2, 1]) {
        await c.query(
          `insert into tenant.change_log (tenant_id, id, txid, type_id, record_id, kind, version)
           values ($1::uuid, $2::uuid, $3::bigint, $4::uuid, $5::uuid, 'created', 1)`,
          [t.tenantId, newId(), String(numbers[at]), TYPE, ids[at]],
        );
      }
      await c.query('commit');
    });
    const read = await poll(t.tenantId, 0n);
    expect(read.rows.map((row) => row.txid)).toEqual(numbers);
    expect(recordIds(read)).toEqual(ids);
  });

  it(
    'leaves out the rows of a transaction still open and returns them once it committed',
    async () => {
      const start = (await poll(a.tenantId, 0n)).horizon;
      await withConn('client', a.target, async (w) => {
        await w.query('begin');
        const { txid, ids } = await insertRows(w, a.tenantId, 1);
        const during = await poll(a.tenantId, start);
        expect(during.horizon <= txid).toBe(true);
        expect(recordIds(during)).not.toContain(ids[0]);
        await w.query('commit');
        await waitForHorizonPast(a.databaseId, txid);
        const after = await poll(a.tenantId, during.horizon);
        const got = after.rows.filter((r) => r.recordId === ids[0]);
        expect(got).toEqual([
          {
            typeId: TYPE,
            recordId: ids[0],
            subject: null,
            userId: null,
            kind: 'created',
            version: 1,
            txid,
          },
        ]);
      });
    },
    HORIZON_CASE_MS,
  );

  it(
    'returns each of two writers that commit out of order exactly once over repeated polls',
    async () => {
      let cursor = (await poll(a.tenantId, 0n)).horizon;
      const seen: (string | null)[] = [];
      const pollOnce = async () => {
        const read = await poll(a.tenantId, cursor);
        expect(read.horizon >= cursor).toBe(true);
        seen.push(...recordIds(read));
        cursor = read.horizon;
        return read;
      };
      let first: { txid: bigint; ids: string[] } = { txid: 0n, ids: [] };
      let second: { txid: bigint; ids: string[] } = { txid: 0n, ids: [] };
      await withConn('client', a.target, async (slow) => {
        // The slow writer starts first (the lower number) and commits last, held under 3 seconds.
        await slow.query('begin');
        first = await insertRows(slow, a.tenantId, 1);
        second = await commitRows(a, 1);
        expect(second.txid > first.txid).toBe(true);
        const read = await pollOnce();
        expect(read.horizon <= first.txid).toBe(true);
        await new Promise((r) => setTimeout(r, 300));
        await pollOnce();
        await slow.query('commit');
      });
      const wanted = [first.ids[0], second.ids[0]];
      await pollUntil(async () => {
        await pollOnce();
        return wanted.every((id) => seen.includes(id));
      }, HORIZON_MS);
      await pollOnce();
      await pollOnce();
      expect(seen.filter((id) => id === wanted[0])).toHaveLength(1);
      expect(seen.filter((id) => id === wanted[1])).toHaveLength(1);
    },
    HORIZON_CASE_MS,
  );

  it(
    'returns 2,000 rows and overflow when 2,001 are in the range',
    async () => {
      expect(FEED_ROW_LIMIT).toBe(2000);
      const tenant = await freshTenant();
      const start = (await poll(tenant.tenantId, 0n)).horizon;
      const { txid, ids } = await commitRows(tenant, FEED_ROW_LIMIT + 1);
      await waitForHorizonPast(tenant.databaseId, txid);
      const read = await poll(tenant.tenantId, start);
      expect(read.overflow).toBe(true);
      expect(read.rows).toHaveLength(FEED_ROW_LIMIT);
      expect(read.rows.every((r) => r.txid === txid && ids.includes(String(r.recordId)))).toBe(
        true,
      );
    },
    HORIZON_CASE_MS,
  );

  it(
    "never returns another tenant's rows",
    async () => {
      const { txid, ids } = await commitRows(b, 3);
      await waitForHorizonPast(b.databaseId, txid);
      const own = await poll(b.tenantId, 0n);
      expect(recordIds(own)).toEqual(expect.arrayContaining(ids));
      const other = await poll(a.tenantId, 0n);
      for (const id of ids) expect(recordIds(other)).not.toContain(id);
    },
    HORIZON_CASE_MS,
  );

  it('does not depend on the expiry: an old transaction number in a live slot is not returned for a fresh cursor', async () => {
    const tenant = await freshTenant();
    const cursor = (await poll(tenant.tenantId, 0n)).horizon;
    const recordId = newId();
    // As a 16-day-old row would be: a low transaction number, but in today's slot.
    await withConn('migrator', tenant.target, async (m) => {
      await m.query('begin');
      await m.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await m.query(
        `insert into tenant.change_log (tenant_id, slot, id, txid, type_id, record_id, kind, version)
          values ($1::uuid, (extract(epoch from now())::bigint / 86400) % 16, $2::uuid, 3,
            $3::uuid, $4::uuid, 'created', 1)`,
        [tenant.tenantId, newId(), TYPE, recordId],
      );
      await m.query('commit');
    });
    expect(recordIds(await poll(tenant.tenantId, 0n))).toContain(recordId);
    expect(recordIds(await poll(tenant.tenantId, cursor))).not.toContain(recordId);
  });
});

describe('the epoch', () => {
  it('is 1 without a row and rises by one with each bumpFeedEpoch', async () => {
    const tenant = await freshTenant();
    expect((await poll(tenant.tenantId, 0n)).epoch).toBe(1);
    expect(await bumpFeedEpoch(tenant.tenantId)).toBe(2);
    expect((await poll(tenant.tenantId, 0n)).epoch).toBe(2);
    expect(await bumpFeedEpoch(tenant.tenantId)).toBe(3);
    expect((await poll(tenant.tenantId, 0n)).epoch).toBe(3);
    // Another tenant's epoch stays where it was.
    expect((await poll(b.tenantId, 0n)).epoch).toBe(1);
  });

  it('bumpFeedEpoch leaves one audit row feed.epoch_bumped, one outbox event and one tick', async () => {
    const tenant = await freshTenant();
    const state = () =>
      asTenant(tenant.tenantId, async (q) => ({
        audit: await q.query(
          `select actor_user_id, object_kind, object_id::text as object_id, detail
            from ${AUDIT_LOG_SOURCE} a where action = 'feed.epoch_bumped'`,
        ),
        outbox: await q.query(`select topic, payload from ${OUTBOX_SOURCE} o where topic = $1`, [
          'feed.epoch_bumped',
        ]),
        ticks: Number(
          (
            await q.query<Row>(`select count(*)::int as n from feed.ticks where tenant_id = $1`, [
              tenant.tenantId,
            ])
          )[0]?.n,
        ),
        log: Number((await q.query<Row>(`select count(*)::int as n from tenant.change_log`))[0]?.n),
      }));
    const before = await state();
    expect(await bumpFeedEpoch(tenant.tenantId)).toBe(2);
    const after = await state();
    expect(before.audit).toEqual([]);
    expect(after.audit).toEqual([
      {
        actor_user_id: null,
        object_kind: 'tenant',
        object_id: tenant.tenantId,
        detail: { epoch: 2 },
      },
    ]);
    expect(after.outbox).toEqual([{ topic: 'feed.epoch_bumped', payload: { epoch: 2 } }]);
    expect(after.ticks - before.ticks).toBe(1);
    // The epoch is no record and no subject: the change log is not written.
    expect(after.log).toBe(before.log);
  });
});

describe('readFeedHeads', () => {
  /** Commits one tick of `tenant` as the client role; resolves to its transaction number. */
  const tick = (tenant: TestTenant) =>
    withConn('client', tenant.target, async (conn) => {
      await conn.query('begin');
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await conn.query(`insert into feed.ticks (tenant_id) values ($1::uuid)`, [tenant.tenantId]);
      const [row] = await conn.query<Row>(`select pg_current_xact_id()::text as txid`);
      await conn.query('commit');
      return BigInt(String(row?.txid));
    });

  it("gives each tenant's highest tick at or above the number asked for", async () => {
    const x = await freshTenant();
    const y = await freshTenant();
    const x1 = await tick(x);
    const y1 = await tick(y);
    const x2 = await tick(x);
    expect(x1 < y1 && y1 < x2).toBe(true);

    const fromX1 = await readFeedHeads(x.databaseId, x1);
    expect(typeof fromX1.horizon).toBe('bigint');
    expect(fromX1.heads.get(x.tenantId)).toBe(x2);
    expect(fromX1.heads.get(y.tenantId)).toBe(y1);

    const fromX2 = await readFeedHeads(x.databaseId, x2);
    expect(fromX2.heads.get(x.tenantId)).toBe(x2);
    expect(fromX2.heads.has(y.tenantId)).toBe(false);

    const above = await readFeedHeads(x.databaseId, x2 + 1n);
    expect(above.heads.has(x.tenantId)).toBe(false);

    const all = await readFeedHeads(x.databaseId, null);
    expect(all.heads.get(x.tenantId)).toBe(x2);
    expect(all.heads.get(y.tenantId)).toBe(y1);
  });
});

describe('expireFeed', () => {
  let copy: FeedCopy;
  beforeAll(async () => {
    copy = await copies.make();
  }, SCRATCH_TIMEOUT_MS);

  it("keeps today's and the last 13 days' rows and empties the two days ahead", async () => {
    copy.stubTenant();
    const tenant = { tenantId: newId(), databaseId: copy.id, target: copy.target };
    // One row per day back: k = 0 (today) to 15; the slot of k = 14 and 15 is one of the two
    // days ahead, which `feed.expire()` empties.
    const back = Array.from({ length: 16 }, (_, k) => ({ k, id: newId(), record_id: newId() }));
    const slots = await withConn('migrator', tenant.target, async (m) => {
      await m.query('begin');
      await m.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      await m.query(
        `insert into tenant.change_log (tenant_id, slot, id, type_id, record_id, kind, version)
          select $1::uuid, ((extract(epoch from now())::bigint / 86400) - r.k + 16) % 16, r.id,
            $2::uuid, r.record_id, 'created', 1
          from jsonb_to_recordset($3::jsonb) as r(k int, id uuid, record_id uuid)`,
        [tenant.tenantId, TYPE, JSON.stringify(back)],
      );
      const found = await m.query<Row>(
        `select record_id::text as record_id, slot from tenant.change_log`,
      );
      await m.query('commit');
      return new Map(found.map((r) => [String(r.record_id), Number(r.slot)]));
    });
    expect(new Set(slots.values()).size).toBe(16);

    await expireFeed(tenant.databaseId);
    const left = await withConn('migrator', tenant.target, async (m) => {
      await m.query('begin');
      await m.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await m.query<Row>(`select record_id::text as record_id from tenant.change_log`);
      await m.query('rollback');
      return rows.map((r) => String(r.record_id));
    });
    const kept = back.filter((r) => left.includes(r.record_id)).map((r) => r.k);
    expect(kept).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });
});

describe('configuredDatabaseIds', () => {
  it('lists the configured database ids without DISPATCH_TENANT_DATABASE_URL', () => {
    const url = (db: string) => `postgres://someone:secret@localhost:5432/${db}`;
    const env = {
      PLATFORM_DATABASE_URL: url('p'),
      TENANT_DATABASE_URL: url('t'),
      TENANT_DATABASE_URL_B: url('b'),
      CLIENT_TENANT_DATABASE_URL_C: url('c'),
    };
    expect(configuredDatabaseIds(env).sort()).toEqual(['b', 'c', 'main']);
    expect(configuredDatabaseIds({ ...env, ADMIN_TENANT_DATABASE_URL_D: url('d') }).sort()).toEqual(
      ['b', 'c', 'main'],
    );
  });

  it("lists this run's tenant databases from the process environment", () => {
    expect(configuredDatabaseIds().sort()).toEqual(
      tenantDatabases()
        .map((d) => d.id)
        .sort(),
    );
  });
});
