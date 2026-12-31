// T02BS11: the job `records.counts` (docs/design/part-02.md 2.17 and section 4, "Jobs"). A run
// counts the live records of each `json` type in one read and writes `tenant.record_counts`
// through one commit, only when a count changed or the last write is more than an hour old: the
// first run writes the counts and `counted_at`, a run with nothing changed writes nothing, a
// changed count is written in the same run, a type whose last record was deleted loses its row,
// and an hour later the unchanged counts are written again. The schedule runs every 600 seconds.
// TS10BS26: a run for a tenant with a large type looks at the requests of staff too, and one for any
// other tenant does not. Only a request that is refused is made here: a planned type would leave a table
// to make on `test` (the cases that plan are in record-type-moves-watch.test.ts).
import { commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, testRecordPlacement, withConn } from '@erp/db/testing';
import { configureJobs, jobEvent, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordTypeDef, SchemaView } from '@erp/records';
import { insertRawRecord, recordTablesOf, sampleSchema } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  RECORD_COUNTS_ACTION,
  RECORD_COUNTS_JOB,
  RECORD_COUNTS_TOPIC,
} from '../../src/jobs/records-counts.ts';
import { seedTenant } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  configureJobs({});
  await closeConnections();
  vi.resetModules();
});

const SAMPLE = sampleSchema().types.find((t) => t.storage === 'json') as RecordTypeDef;
const OTHER: RecordTypeDef = { ...SAMPLE, id: newId(), key: 'counts_other' };
const SCHEMA: SchemaView = { types: [SAMPLE, OTHER] };
const HOUR_MS = 60 * 60 * 1000;

const tenants: string[] = [];
let a: TenantDb;
let b: TenantDb;

const put = async (db: TenantDb, typeId: string, n: number) => {
  for (let i = 0; i < n; i++) await insertRawRecord(db, typeId, {}, { schema: SCHEMA });
};

/** Plain SQL as the migrator, with the tenant set and committed. */
function asMigrator<T>(tenantId: string, text: string, params: unknown[] = []): Promise<T[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (e) {
      await c.query('rollback');
      throw e;
    }
  });
}

/** Writes the event that starts `records.counts` for the tenant of `db`, then runs its jobs. */
async function runCounts(db: TenantDb) {
  await commitChange(db, {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'countstest.enqueue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({}),
    events: () => [jobEvent(RECORD_COUNTS_JOB, {})],
  });
  const ran = await runJobsUntilIdle({ tenantIds: [db.tenantId] });
  return ran.filter((r) => r.job === RECORD_COUNTS_JOB).map((r) => r.outcome);
}

interface CountRow {
  type_id: string;
  live_count: string;
  counted_at: Date;
}
const table = (db: TenantDb) =>
  asMigrator<CountRow>(
    db.tenantId,
    `select type_id::text as type_id, live_count::text as live_count, counted_at
       from tenant.record_counts order by type_id`,
  );
const countsOf = async (db: TenantDb) =>
  Object.fromEntries((await table(db)).map((r) => [r.type_id, Number(r.live_count)]));
const refreshes = async (db: TenantDb) =>
  Number(
    (
      await asMigrator<{ n: string }>(
        db.tenantId,
        'select count(*)::text as n from tenant.audit_log where action = $1',
        [RECORD_COUNTS_ACTION],
      )
    )[0]?.n,
  );
const refreshedEvents = (db: TenantDb) =>
  asMigrator<{ payload: unknown }>(
    db.tenantId,
    'select payload from tenant.outbox where topic = $1 order by created_at',
    [RECORD_COUNTS_TOPIC],
  );

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  // Tenants on a plan with the feature `core`, which the job names.
  const ta = await seedTenant({
    subdomain: unique('cnta'),
    plan: 'standard',
    users: [`${unique('own')}@example.test`],
  });
  const tb = await seedTenant({
    subdomain: unique('cntb'),
    plan: 'standard',
    users: [`${unique('own')}@example.test`],
  });
  tenants.push(ta.tenantId, tb.tenantId);
  a = getTenantDb(ta.tenantId);
  b = getTenantDb(tb.tenantId);
  await put(a, SAMPLE.id, 3);
  await put(a, OTHER.id, 2);
  await put(b, SAMPLE.id, 4);
}, 60_000);

afterEach(() => {
  vi.useRealTimers();
});

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [tenants]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]);
  });
  for (const id of tenants) await purgeTenant(id);
  resetJobs();
}, 30_000);

describe('records.counts', () => {
  it('is scheduled every 600 seconds, on queue bulk with feature core', () => {
    const schedule = registeredSchedules().find((s) => s.name === 'records.counts');
    expect(schedule?.everySeconds).toBe(600);
    expect(schedule?.job).toMatchObject({
      name: RECORD_COUNTS_JOB,
      queue: 'bulk',
      feature: 'core',
    });
  });

  it('writes the counts and counted_at of the run, with one audit row and one event', async () => {
    const before = Date.now();
    expect(await runCounts(a)).toEqual(['done']);
    const rows = await table(a);
    expect(await countsOf(a)).toEqual({ [SAMPLE.id]: 3, [OTHER.id]: 2 });
    for (const row of rows) {
      const at = new Date(row.counted_at).getTime();
      expect(at).toBeGreaterThanOrEqual(before - 1000);
      expect(at).toBeLessThanOrEqual(Date.now() + 1000);
    }
    expect(await refreshes(a)).toBe(1);
    expect((await refreshedEvents(a)).map((e) => e.payload)).toEqual([{ types: 2 }]);
    // Only the running tenant's table is written: B's stays empty, its records uncounted.
    expect(await table(b)).toEqual([]);
  }, 60_000);

  it('a run with nothing changed writes nothing', async () => {
    const rows = await table(a);
    expect(await runCounts(a)).toEqual(['done']);
    expect(await table(a)).toEqual(rows);
    expect(await refreshes(a)).toBe(1);
    expect(await refreshedEvents(a)).toHaveLength(1);
  }, 60_000);

  it('a changed count is written in the same run; a type whose last record was deleted loses its row', async () => {
    await put(a, SAMPLE.id, 1);
    // The table of the type that is deleted: under `pnpm test:moved` the sample type has another one.
    const { records } = await recordTablesOf(a, OTHER.id);
    await asMigrator(a.tenantId, `update ${records} set deleted_at = now() where type_id = $1`, [
      OTHER.id,
    ]);
    expect(await runCounts(a)).toEqual(['done']);
    expect(await countsOf(a)).toEqual({ [SAMPLE.id]: 4 });
    expect(await refreshes(a)).toBe(2);
    expect((await refreshedEvents(a)).map((e) => e.payload)).toEqual([{ types: 2 }, { types: 1 }]);
  }, 60_000);

  it('writes the unchanged counts again with a clock an hour later, then nothing', async () => {
    const [old] = await table(a);
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(Date.now() + HOUR_MS + 60_000);
    const later = Date.now();
    expect(await runCounts(a)).toEqual(['done']);
    expect(await refreshes(a)).toBe(3);
    const [now] = await table(a);
    expect(now?.live_count).toBe(old?.live_count);
    expect(new Date(now?.counted_at as Date).getTime()).toBeGreaterThanOrEqual(later - 1000);
    expect(await runCounts(a)).toEqual(['done']);
    expect(await refreshes(a)).toBe(3);
  }, 60_000);

  it('answers staff in the same run once the tenant has a large type, and not before', async () => {
    // A type of the tenant that is not in its configuration, asked for by staff.
    const typeId = newId();
    const mirror = () =>
      withConn('migrator', 'platform', (c) =>
        c.query<{ state: string; last_error: unknown }>(
          `select state, last_error from platform.record_type_moves
            where tenant_id = $1::uuid and type_id = $2::uuid`,
          [b.tenantId, typeId],
        ),
      );
    await withConn('admin', 'platform', (c) =>
      c.query(
        `insert into platform.record_type_moves (tenant_id, type_id, state, requested_at, cancel_requested_at)
         values ($1::uuid, $2::uuid, 'requested', clock_timestamp(), clock_timestamp())`,
        [b.tenantId, typeId],
      ),
    );
    expect(await runCounts(b)).toEqual(['done']);
    expect(await countsOf(b)).toEqual({ [SAMPLE.id]: 4 });
    if (testRecordPlacement() === 'moved')
      return expect(await mirror()).toMatchObject([{ state: 'cancelled' }]);
    expect(await mirror()).toEqual([{ state: 'requested', last_error: null }]);
    vi.stubEnv('TYPE_MOVE_STAFF_MIN', '4');
    try {
      expect(await runCounts(b)).toEqual(['done']);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await mirror()).toEqual([{ state: 'cancelled', last_error: null }]);
  }, 60_000);

  it("counts another tenant's records for that tenant only", async () => {
    expect(await runCounts(b)).toEqual(['done']);
    expect(await countsOf(b)).toEqual({ [SAMPLE.id]: 4 });
    expect(await countsOf(a)).toEqual({ [SAMPLE.id]: 4 });
  }, 60_000);
});
