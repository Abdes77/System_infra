// The job `record-index-fill` (step T01BS03, docs/design/part-01.md §2.3 fork 4): pass 1 once a
// UTC day per tenant, then the fill within a cap, so a field flagged on a type nobody writes gets
// ready without a release, a tenant with nothing to fill costs one query, and the other jobs of
// the scheduled route still run.
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import type { RecordTypeDef, SchemaView } from '@erp/records';
import { insertRawRecord, sampleSchema, testIndexTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Budget, type CronJob, jobs } from '../../src/cron.ts';
import {
  fillTenantRecordIndex,
  RECORD_INDEX_ENSURE_CURSOR,
  recordIndexFillJob,
} from '../../src/record-index-fill.ts';

// T01BS04 makes `insertRawRecord` write entries when the sample flags every field.
vi.stubEnv('SAMPLE_FORCE_INDEXED', '');

const base = (() => {
  const type = sampleSchema().types.find((t) => t.storage === 'json');
  if (!type) throw new Error('no json sample type');
  return type;
})();
const idOf = (key: string): string => {
  const field = base.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
/** The sample type with exactly the fields of `flagged` flagged `indexed`. */
const viewWith = (flagged: readonly string[]): SchemaView => ({
  types: [
    {
      ...base,
      fields: base.fields.map(({ indexed: _i, ...f }) =>
        flagged.includes(f.key) ? { ...f, indexed: true } : f,
      ),
    } as RecordTypeDef,
  ],
});

/** A real tenant handle whose read transactions are counted (and may move a fake clock). */
function counted(tenantId: string, onRead: () => void = () => {}) {
  const db = getTenantDb(tenantId);
  const counts = { reads: 0, queries: 0 };
  const read = db.read.bind(db);
  (db as { read: TenantDb['read'] }).read = (fn) => {
    counts.reads++;
    onRead();
    return read((tx) =>
      fn({
        tenantId: tx.tenantId,
        query: (text, params) => {
          counts.queries++;
          return tx.query(text, params);
        },
      }),
    );
  };
  return { db, counts };
}

async function read<T>(tenantId: string, text: string, params: unknown[] = []): Promise<T[]> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    try {
      return (await c.query(text, params)) as T[];
    } finally {
      await c.query('rollback');
    }
  });
}
const stateRows = (tenantId: string) =>
  read<{ field_id: string; ready: boolean }>(
    tenantId,
    'select field_id::text, ready from tenant.record_index_fields order by field_id',
  );
const entryCount = async (tenantId: string, fieldId: string) =>
  Number(
    (
      await read<{ n: string }>(
        tenantId,
        `select count(*)::text as n from ${testIndexTable()} where field_id = $1::uuid`,
        [fieldId],
      )
    )[0]?.n,
  );

const roomy = (): Budget => ({ remainingMs: () => 20_000, expired: () => false });
const offset = { ms: 0 };
const clock = () => new Date(Date.now() + offset.ms);

let tenants: TestTenant[] = [];
beforeAll(async () => {
  for (let i = 0; i < 3; i++) tenants.push(await createTestTenant());
});
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
  tenants = [];
});

describe('the job record-index-fill', () => {
  it('is one of the jobs of the scheduled route', () => {
    expect(jobs.map((j) => j.name)).toContain('record-index-fill');
  });

  it('costs a tenant with nothing to fill one tenant query', async () => {
    const t = tenants[0] as TestTenant;
    const { db, counts } = counted(t.tenantId);
    let schemaLoads = 0;
    const options = {
      dbOf: () => db,
      schemaOf: async () => {
        schemaLoads++;
        return { types: [] };
      },
    };
    const job = recordIndexFillJob(options);
    await job.run(t.tenantId, roomy());
    // The first call of the day ran pass 1.
    expect(schemaLoads).toBe(1);
    const today = new Date().toISOString().slice(0, 10);
    const cursor = `${RECORD_INDEX_ENSURE_CURSOR}:${t.tenantId}`;
    expect(await platformApi().job_cursor_get(cursor)).toBe(today);

    // A later call the same day: the day is kept in memory, so not even the cursor is read (an
    // emptied cursor does not bring pass 1 back), and the one query finds nothing open.
    await platformApi('migrator').job_cursor_set(cursor, '');
    counts.reads = 0;
    counts.queries = 0;
    await job.run(t.tenantId, roomy());
    expect(counts).toEqual({ reads: 1, queries: 1 });
    expect(schemaLoads).toBe(1);

    // Another process reads the cursor once instead: set for today, no pass 1.
    await platformApi('migrator').job_cursor_set(cursor, today);
    counts.reads = 0;
    counts.queries = 0;
    await recordIndexFillJob(options).run(t.tenantId, roomy());
    expect(counts).toEqual({ reads: 1, queries: 1 });
    expect(schemaLoads).toBe(1);
  });

  it('makes a field flagged on a type with no writes ready: pass 1 by the daily cursor, then the fill', async () => {
    const t = tenants[1] as TestTenant;
    const db = getTenantDb(t.tenantId);
    for (let i = 0; i < 30; i++) {
      await insertRawRecord(db, base.id, i % 4 === 0 ? {} : ({ [idOf('number')]: i } as never));
    }
    let view = viewWith(['number']);
    offset.ms = 0;
    const job = recordIndexFillJob({ now: clock, schemaOf: async () => view });

    // Pass 1 adds the state row; the 60-second rule holds the fill.
    await job.run(t.tenantId, roomy());
    expect(await stateRows(t.tenantId)).toEqual([{ field_id: idOf('number'), ready: false }]);
    expect(await entryCount(t.tenantId, idOf('number'))).toBe(0);

    // A minute later the next call fills it.
    offset.ms = 61_000;
    await job.run(t.tenantId, roomy());
    expect(await stateRows(t.tenantId)).toEqual([{ field_id: idOf('number'), ready: true }]);
    expect(await entryCount(t.tenantId, idOf('number'))).toBe(22);

    // A field flagged later the same day waits for the next day's pass 1.
    view = viewWith(['number', 'date']);
    await job.run(t.tenantId, roomy());
    expect(await stateRows(t.tenantId)).toHaveLength(1);
    offset.ms = 24 * 3_600_000;
    const next = await fillTenantRecordIndex(t.tenantId, roomy(), {
      now: clock,
      schemaOf: async () => view,
    });
    expect(next.ensured).toBe(true);
    const rows = await stateRows(t.tenantId);
    expect(rows.map((r) => r.field_id).sort()).toEqual([idOf('number'), idOf('date')].sort());
    offset.ms = 0;
  });

  it('stops within its cap, so a later job still runs', async () => {
    const t = tenants[2] as TestTenant;
    const db = getTenantDb(t.tenantId);
    // 2,500 records: three pages and the page that makes the field ready.
    for (let start = 0; start < 2_500; start += 25) {
      await Promise.all(
        Array.from({ length: 25 }, (_, k) =>
          insertRawRecord(db, base.id, { [idOf('number')]: start + k } as never),
        ),
      );
    }
    const view = viewWith(['number']);
    // The route's clock: every read transaction of this tenant costs two seconds.
    const route = { t: 0, ticking: false };
    const budget: Budget = {
      remainingMs: () => Math.max(0, 20_000 - route.t),
      expired: () => route.t >= 20_000,
    };
    const { db: slow } = counted(t.tenantId, () => {
      if (route.ticking) route.t += 2_000;
    });
    offset.ms = 0;
    const fill = recordIndexFillJob({ now: clock, schemaOf: async () => view, dbOf: () => slow });
    // First call: pass 1; the new row waits for the 60-second rule.
    await fill.run(t.tenantId, budget);
    expect(await stateRows(t.tenantId)).toEqual([{ field_id: idOf('number'), ready: false }]);

    let later: number | null = null;
    const laterJob: CronJob = {
      name: 'later',
      async run(_tenantId, b) {
        if (!b.expired()) later = b.remainingMs();
      },
    };
    offset.ms = 61_000;
    route.ticking = true;
    for (const job of [fill, laterJob]) await job.run(t.tenantId, budget);
    // The cap is 5 seconds (less than a third of 18 s left): two pages, then it stopped.
    expect(route.t).toBeLessThanOrEqual(2_000 + 5_000 + 2_000);
    expect(later).toBeGreaterThan(0);
    const [state] = await read<{ ready: boolean; fill_after: string | null }>(
      t.tenantId,
      'select ready, fill_after::text from tenant.record_index_fields',
    );
    expect(state?.ready).toBe(false);
    expect(state?.fill_after).not.toBeNull();
    expect(await entryCount(t.tenantId, idOf('number'))).toBe(2_000);

    // Later calls finish it.
    route.ticking = false;
    for (let i = 0; i < 5; i++) await fill.run(t.tenantId, roomy());
    expect(await stateRows(t.tenantId)).toEqual([{ field_id: idOf('number'), ready: true }]);
    expect(await entryCount(t.tenantId, idOf('number'))).toBe(2_500);
    offset.ms = 0;
  }, 60_000);
});
