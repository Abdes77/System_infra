// H3: a firing of a scheduled import is a call to an outside system like that of a data source: it
// asks the quota `datasources.calls_month` before it calls, and is counted once it left.
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { type FireWorld, fireWorld, R, replyOf, rowsOf, tag } from './fire-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.setConfig({ testTimeout: 60_000 });

let x: FireWorld;
const kept = setQuotaUsage(quotaUsageCache());
beforeAll(async () => {
  x = await fireWorld();
}, 180_000);
beforeEach(async () => {
  setQuotaUsage(quotaUsageCache());
  await x.reset();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  setQuotaUsage(kept);
  await x?.close();
}, 60_000);

const counted = async (): Promise<number> => {
  const rows = await withConn('admin', 'platform', (c) =>
    c.query<{ n: number }>(
      `select coalesce(sum(value), 0)::int as n from platform.usage_daily
        where tenant_id = $1 and metric = 'datasource_calls'`,
      [x.tenantId],
    ),
  );
  return Number(rows[0]?.n);
};
const today = () => new Date().toISOString().slice(0, 10);
/** This process measures `n` calls of the month. */
const measured = (n: number) =>
  setQuotaUsage(
    quotaUsageCache({
      read: async () => [
        { metric: 'datasource_calls', latest: n, latestDay: today(), monthSum: n },
      ],
    }),
  );
const LIMIT = { 'datasources.calls_month': 5, 'limits.enforce': 1 };

it('makes no call once the calls of the month are used up, says so and stays armed', async () => {
  const s = await x.schedule(replyOf(rowsOf(tag(), 2)));
  await x.setLimits(LIMIT);
  measured(5);
  const before = await counted();
  expect(await x.fire(s.id)).toBe('done');
  expect(await x.row(s.id)).toMatchObject({ lastCode: 'quota_exceeded', status: 'active' });
  expect(await x.pending(s.id)).toHaveLength(1);
  // A manual firing asks too.
  await x.queueManual(s.id);
  await x.work();
  expect(s.requests()).toBe(0);
  expect(await x.imports(s.id)).toEqual([]);
  expect(await counted()).toBe(before);
});

it('counts each call that left, a refused answer included, against the limit at once', async () => {
  const s = await x.schedule(replyOf(rowsOf(tag(), 2)));
  await x.setLimits(LIMIT);
  measured(3);
  const before = await counted();
  expect(await x.fire(s.id)).toBe('done');
  expect(await x.imports(s.id)).toHaveLength(1);
  expect(await counted()).toBe(before + 1);

  const refused = await x.schedule({ status: 404 });
  await x.fire(refused.id);
  expect(await x.row(refused.id)).toMatchObject({ lastCode: 'upstream_status' });
  expect(await counted()).toBe(before + 2);

  // 3 measured and 2 of this process: the fifth was the last.
  const third = await x.schedule(replyOf(rowsOf(tag(), 1)));
  await x.fire(third.id);
  expect(await x.row(third.id)).toMatchObject({ lastCode: 'quota_exceeded' });
  expect([refused.requests(), third.requests()]).toEqual([1, 0]);
});

it('counts nothing for a firing refused before its call', async () => {
  const s = await x.schedule(replyOf(rowsOf(tag(), 1)));
  await x.hold(x.anna, R.writer);
  const before = await counted();
  await x.fire(s.id);
  expect(await x.row(s.id)).toMatchObject({ lastCode: 'owner_no_grant' });
  expect(await counted()).toBe(before);
});
