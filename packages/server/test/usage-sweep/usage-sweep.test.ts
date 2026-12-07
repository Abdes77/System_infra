// The daily usage sweep: seats and records per tenant, once a day, within a budget.
import { getTenantDb, platformApi } from '@erp/db';
import { purgeTenant, withConn } from '@erp/db/testing';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Budget } from '../../src/cron.ts';
import { seedTenant } from '../../src/testing.ts';
import { sweepUsage, usageSweepJob } from '../../src/usage-sweep.ts';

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
    expect(await usage(a.tenantId)).toEqual({ seats: 3, records: 3 });
    expect(await usage(b.tenantId)).toEqual({ seats: 1, records: 2 });
  });

  it('a second sweep on the same day changes nothing', async () => {
    const result = await sweepUsage(unlimited, { ...options, now: () => at, only });
    expect(result.swept).toBe(0);
    expect(await usage(a.tenantId)).toEqual({ seats: 3, records: 3 });
    expect(await usage(b.tenantId)).toEqual({ seats: 1, records: 2 });
    // The job of the route skips a tenant swept today as well.
    await usageSweepJob({ ...options, now: () => at }).run(a.tenantId, unlimited);
    expect(await usage(a.tenantId)).toEqual({ seats: 3, records: 3 });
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
    expect(await usage(a.tenantId)).toEqual({ seats: 3, records: 3 });
    expect(await usage(b.tenantId)).toEqual({ seats: 1, records: 2 });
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
    expect(rows.n).toBe(2);
  });
});
