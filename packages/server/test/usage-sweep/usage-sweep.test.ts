// The daily usage sweep: seats and records per tenant, once a day, within a budget.
import { getTenantDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type ObjectStore, objectStore } from '../../src/adapters/object-store.ts';
import type { ScanResult } from '../../src/adapters/scan.ts';
import type { Budget } from '../../src/cron.ts';
import {
  FILES_SCAN_JOB,
  FILES_SWEEP_JOB,
  scanUpload,
  sweepFiles,
} from '../../src/jobs/file-jobs.ts';
import { seedTenant } from '../../src/testing.ts';
import { measureTenantUsage, sweepUsage, usageSweepJob } from '../../src/usage-sweep.ts';
import { contextOf, fileRow, fileState, hasBytes, inTenant } from '../files/jobs-support.ts';
import { useLocalStore } from '../files/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const schema = sampleSchema();
const jsonType = schema.types.find((t) => t.storage === 'json');
if (!jsonType) throw new Error('the sample schema has no json type');
const options = { schemaOf: async () => ({ types: [jsonType] }) };
const at = new Date('2031-03-04T10:00:00Z');
const DAY = '2031-03-04';
const unique = (p: string) => `${p}${Math.random().toString(36).slice(2, 8)}`;

const unlimited: Budget = { remainingMs: () => 1e9, expired: () => false };
/** A budget that is used up after `n` checks. */
const afterChecks = (n: number): Budget => {
  let left = n;
  return {
    remainingMs: () => 1,
    expired: () => left-- <= 0,
  };
};

let a: Awaited<ReturnType<typeof seedTenant>>;
let b: Awaited<ReturnType<typeof seedTenant>>;
let only: Set<string>;

async function usage(tenantId: string): Promise<Record<string, number>> {
  return withConn('migrator', 'platform', async (c) => {
    const rows = await c.query(
      'select metric, value::int as value from platform.usage_daily where tenant_id = $1 and day = $2',
      [tenantId, DAY],
    );
    return Object.fromEntries(
      rows.map((r: { metric: string; value: number }) => [r.metric, r.value]),
    );
  });
}
async function forget(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.usage_daily where tenant_id = $1', [tenantId]);
  });
  await platformApi().job_cursor_set(`usage.sweep:${tenantId}`, '');
}

beforeAll(async () => {
  a = await seedTenant({
    subdomain: unique('ua'),
    plan: 'standard',
    users: [`${unique('o')}@a.test`, `${unique('m')}@a.test`, `${unique('n')}@a.test`],
  });
  b = await seedTenant({
    subdomain: unique('ub'),
    plan: 'standard',
    users: [`${unique('o')}@b.test`],
  });
  only = new Set([a.tenantId, b.tenantId]);
  // a: scanning 10, clean 20, infected 30 count; uploading, failed and deleted do not. b: 7.
  const files: [string, string, number, boolean][] = [
    [a.tenantId, 'scanning', 10, false],
    [a.tenantId, 'clean', 20, false],
    [a.tenantId, 'infected', 30, false],
    [a.tenantId, 'uploading', 100, false],
    [a.tenantId, 'failed', 200, false],
    [a.tenantId, 'clean', 400, true],
    [b.tenantId, 'clean', 7, false],
  ];
  for (const [tenantId, status, size, deleted] of files) {
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('select set_config($1, $2, false)', ['app.tenant_id', tenantId]);
      await c.query(
        `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status, deleted_at)
         values ($1::uuid, $2::uuid, 'attachment', 'f', 'text/plain', $3, $4, case when $5 then now() end)`,
        [tenantId, newId(), size, status, deleted],
      );
    });
  }
  for (let i = 0; i < 3; i++) await insertRawRecord(getTenantDb(a.tenantId), jsonType.id, {});
  for (let i = 0; i < 2; i++) await insertRawRecord(getTenantDb(b.tenantId), jsonType.id, {});
});
afterAll(async () => {
  for (const t of [a, b]) if (t) await purgeTenant(t.tenantId);
});

describe('the usage sweep', () => {
  it('writes the seats and records of each tenant, never those of another', async () => {
    const result = await sweepUsage(unlimited, { ...options, now: () => at, only });
    expect(result).toEqual({ swept: 2, done: true });
    expect(await usage(a.tenantId)).toEqual({ seats: 3, records: 3, storage_bytes: 60 });
    expect(await usage(b.tenantId)).toEqual({ seats: 1, records: 2, storage_bytes: 7 });
  });

  it('a second sweep on the same day changes nothing', async () => {
    const result = await sweepUsage(unlimited, { ...options, now: () => at, only });
    expect(result.swept).toBe(0);
    expect(await usage(a.tenantId)).toEqual({ seats: 3, records: 3, storage_bytes: 60 });
    expect(await usage(b.tenantId)).toEqual({ seats: 1, records: 2, storage_bytes: 7 });
    // The job of the route skips a tenant swept today as well.
    await usageSweepJob({ ...options, now: () => at }).run(a.tenantId, unlimited);
    expect(await usage(a.tenantId)).toEqual({ seats: 3, records: 3, storage_bytes: 60 });
  });

  it('a sweep cut short by the budget finishes on the next call', async () => {
    await forget(a.tenantId);
    await forget(b.tenantId);
    const first = await sweepUsage(afterChecks(0), { ...options, now: () => at, only });
    expect(first).toEqual({ swept: 1, done: false });
    const counts = await Promise.all([a, b].map((t) => usage(t.tenantId)));
    expect(counts.filter((u) => u.seats !== undefined)).toHaveLength(1);
    const second = await sweepUsage(unlimited, { ...options, now: () => at, only });
    expect(second).toEqual({ swept: 1, done: true });
    expect(await usage(a.tenantId)).toEqual({ seats: 3, records: 3, storage_bytes: 60 });
    expect(await usage(b.tenantId)).toEqual({ seats: 1, records: 2, storage_bytes: 7 });
  });

  it('a new day writes a new row', async () => {
    await sweepUsage(unlimited, { ...options, now: () => new Date('2031-03-05T00:00:01Z'), only });
    const rows = await withConn(
      'migrator',
      'platform',
      async (c) =>
        (
          await c.query(
            "select count(*)::int as n from platform.usage_daily where tenant_id = $1 and day = '2031-03-05'",
            [a.tenantId],
          )
        )[0],
    );
    expect(rows.n).toBe(3);
  });

  it('counts a file nobody can check once, from the scan to the removal of its bytes', async () => {
    const t = await createTestTenant();
    try {
      const db = getTenantDb(t.tenantId);
      useLocalStore();
      const store = objectStore() as ObjectStore;
      const stored = async () => {
        const measured = await measureTenantUsage(t.tenantId, { ...options, now: () => at });
        expect((await usage(t.tenantId)).storage_bytes).toBe(measured.storageBytes);
        return measured.storageBytes;
      };
      // 10 bytes each: one a record holds, one that failed for another reason.
      const fileId = await fileRow(t, store, { status: 'scanning', attached: true });
      await fileRow(t, store, { status: 'failed', attached: true });
      expect(await stored()).toBe(10);
      const scan = async (): Promise<ScanResult> => ({ verdict: 'pending', detail: 'UNSUPPORTED' });
      await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId }), { scan });
      expect(await fileState(t, fileId)).toMatchObject({ status: 'failed', deleted: false });
      expect(await stored()).toBe(10);
      // A result that arrives later changes nothing, in the file and in the sum.
      await scanUpload(contextOf(FILES_SCAN_JOB, db, { fileId }), {
        scan: async () => ({ verdict: 'clean' }),
      });
      expect(await stored()).toBe(10);
      // The record let go of it: it counts until the sweep has removed its bytes.
      await inTenant(
        t,
        `update tenant.file_objects set created_at = now() - interval '40 days',
                detached_at = now() - interval '31 days' where id = $1::uuid`,
        [fileId],
      );
      expect(await stored()).toBe(10);
      await sweepFiles(contextOf(FILES_SWEEP_JOB, db, undefined), { store: () => store });
      expect(await fileState(t, fileId)).toMatchObject({ deleted: true });
      expect(await hasBytes(store, t, fileId)).toBe(false);
      expect(await stored()).toBe(0);
    } finally {
      vi.unstubAllEnvs();
      await purgeTenant(t.tenantId);
    }
  });
});
