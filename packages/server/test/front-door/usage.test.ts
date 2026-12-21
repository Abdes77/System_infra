// T06CS11a (KL1, docs/DECISIONS.md): refused requests are still counted, exactly, and their usage
// no longer costs one `usage_add` round trip each. The writes of one tenant and day are coalesced
// (`usage.ts`): at most one in flight, the counters that arrive meanwhile summed into the next,
// which starts when the one in flight ends; every request answers once the write that holds its
// counters ended; no timer.

import type { UsageItem } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FrontDoor } from '../../src/limits/front-door.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { UsageCounters, type UsageWriter, writeUsage } from '../../src/usage.ts';
import { unique } from '../request-path/support.ts';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const AT = new Date('2026-12-18T10:00:00Z');
const counters = (values: Record<string, number>) => {
  const c = new UsageCounters();
  for (const [metric, value] of Object.entries(values)) c.add(metric, value);
  return c;
};

/** A writer whose calls the test ends one by one. */
function heldWriter() {
  const calls: { batch: UsageItem[]; end(error?: Error): void }[] = [];
  const write: UsageWriter = (batch) =>
    new Promise<void>((resolve, reject) => {
      calls.push({ batch, end: (error) => (error ? reject(error) : resolve()) });
    });
  return { write, calls };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('front door: coalesced usage writes', () => {
  it('one write in flight per tenant and day; what arrives meanwhile is summed into the next', async () => {
    const { write, calls } = heldWriter();
    const done: string[] = [];
    const track = (name: string, p: Promise<UsageItem[]>) =>
      p.then((items) => {
        done.push(name);
        return items;
      });
    const first = track('first', writeUsage(write, 't1', counters({ api_calls: 1 }), AT));
    await flush();
    expect(calls).toHaveLength(1);
    const second = track(
      'second',
      writeUsage(write, 't1', counters({ api_calls: 1, 'over.rate.tenant': 1 }), AT),
    );
    const third = track(
      'third',
      writeUsage(write, 't1', counters({ api_calls: 1, 'over.rate.tenant': 1 }), AT),
    );
    // Another tenant, and another day of the same tenant, have lanes of their own.
    const other = writeUsage(write, 't2', counters({ api_calls: 1 }), AT);
    const nextDay = writeUsage(
      write,
      't1',
      counters({ api_calls: 1 }),
      new Date('2026-12-19T00:00:01Z'),
    );
    await flush();
    expect(calls).toHaveLength(3);
    expect(done).toEqual([]);
    calls[0]?.end();
    await flush();
    expect(done).toEqual(['first']);
    // The next write starts as the first ends, with the sums of the two that waited.
    expect(calls).toHaveLength(4);
    expect(calls[3]?.batch).toEqual([
      { tenantId: 't1', day: '2026-12-18', metric: 'api_calls', value: 2 },
      { tenantId: 't1', day: '2026-12-18', metric: 'over.rate.tenant', value: 2 },
    ]);
    calls[3]?.end();
    calls[1]?.end();
    calls[2]?.end();
    // Each request gets its own items back once the write that held them ended.
    expect(await first).toEqual([
      { tenantId: 't1', day: '2026-12-18', metric: 'api_calls', value: 1 },
    ]);
    expect(await second).toEqual([
      { tenantId: 't1', day: '2026-12-18', metric: 'api_calls', value: 1 },
      { tenantId: 't1', day: '2026-12-18', metric: 'over.rate.tenant', value: 1 },
    ]);
    expect((await third).length).toBe(2);
    expect((await other).length).toBe(1);
    expect((await nextDay)[0]?.day).toBe('2026-12-19');
    // Nothing is left: the lane ended, the next request writes at once.
    const later = writeUsage(write, 't1', counters({ api_calls: 1 }), AT);
    await flush();
    expect(calls).toHaveLength(5);
    calls[4]?.end();
    expect((await later).length).toBe(1);
  });

  it('a failed write is logged once and answers nothing stored to every request it held; the next write goes on', async () => {
    const { write, calls } = heldWriter();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = writeUsage(write, 't1', counters({ api_calls: 1 }), AT);
    await flush();
    const joined = [
      writeUsage(write, 't1', counters({ api_calls: 1 }), AT),
      writeUsage(write, 't1', counters({ api_calls: 1 }), AT),
    ];
    calls[0]?.end();
    await flush();
    calls[1]?.end(new Error('down'));
    expect(await first).toHaveLength(1);
    expect(await Promise.all(joined)).toEqual([[], []]);
    expect(logged).toHaveBeenCalledTimes(1);
    const after = writeUsage(write, 't1', counters({ api_calls: 1 }), AT);
    await flush();
    calls[2]?.end();
    expect(await after).toHaveLength(1);
  });

  it('a writer that throws at once is a failed write, not a thrown request', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const write: UsageWriter = () => {
      throw new Error('sync');
    };
    expect(await writeUsage(write, 't1', counters({ api_calls: 1 }), AT)).toEqual([]);
    expect(await writeUsage(write, 't1', counters({ api_calls: 1 }), AT)).toEqual([]);
  });

  it('no timer: the writes run with the clock stopped', async () => {
    vi.useFakeTimers();
    const batches: UsageItem[][] = [];
    const write: UsageWriter = async (batch) => void batches.push(batch);
    const all = Array.from({ length: 5 }, () =>
      writeUsage(write, 't1', counters({ api_calls: 1 }), AT),
    );
    expect((await Promise.all(all)).every((items) => items.length === 1)).toBe(true);
    expect(batches.flat().reduce((sum, item) => sum + item.value, 0)).toBe(5);
    expect(vi.getTimerCount()).toBe(0);
  });
});

/** A tenant with these limits laid over its plan's. */
async function tenantWith(limits: Record<string, number>) {
  const tenant = await seedTenant({
    subdomain: unique('uc'),
    plan: 'standard',
    users: [`${unique('owner')}@example.test`],
  });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenant.tenantId, JSON.stringify(limits)],
    ),
  );
  return tenant;
}

async function usageOf(tenantId: string): Promise<Record<string, number>> {
  const rows = (await withConn('admin', 'platform', (c) =>
    c.query(
      'select metric, sum(value)::int as value from platform.usage_daily where tenant_id = $1 group by metric',
      [tenantId],
    ),
  )) as { metric: string; value: number }[];
  return Object.fromEntries(rows.map((r) => [r.metric, Number(r.value)]));
}

const post = (host: string, path: string): Request =>
  new Request(`https://${host}/api/rpc/${path}`, {
    method: 'POST',
    headers: { origin: `https://${host}`, 'content-type': 'application/json' },
    body: '{}',
  });

describe('front door: refused requests are counted exactly', () => {
  it('enforce: a flood at once, most refused by rate.tenant, adds exactly one api_calls each', async () => {
    const tenant = await tenantWith({ 'rate.tenant': 3, 'limits.enforce': 1 });
    const app = testApp();
    const answers = await Promise.all(
      Array.from({ length: 24 }, () => app.fetch(post(tenant.host, 'branding/get'))),
    );
    const statuses = answers.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(3);
    expect(statuses.filter((s) => s === 429)).toHaveLength(21);
    // Every request answered after the write that held its counters: nothing is left to wait for.
    expect(await usageOf(tenant.tenantId)).toEqual({ api_calls: 24 });
  });

  it('observe: nothing is refused, and every bucket that would have refused adds over.rate.tenant once', async () => {
    const tenant = await tenantWith({ 'rate.tenant': 3, 'limits.enforce': 0 });
    const app = testApp();
    const answers = await Promise.all(
      Array.from({ length: 24 }, () => app.fetch(post(tenant.host, 'branding/get'))),
    );
    expect(answers.every((r) => r.status === 200)).toBe(true);
    const usage = await usageOf(tenant.tenantId);
    expect(usage.api_calls).toBe(24);
    expect(usage['over.rate.tenant']).toBe(21);
    // More requests at once than its db.concurrent (4): the front door counted them, not refused.
    expect(usage['over.db.concurrent'] ?? 0).toBeGreaterThan(0);
  });

  it('a request the front door refused answers 429 TENANT_BUSY with Retry-After, and is counted', async () => {
    const tenant = await tenantWith({ 'limits.enforce': 1 });
    const busy: FrontDoor = {
      enter: async () => ({ ok: false, retryAfterSeconds: 1 }),
      inFlight: () => 0,
      waiting: () => 0,
    };
    const app = testApp({ frontDoor: busy });
    const res = await app.fetch(post(tenant.host, 'branding/get'));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('1');
    expect(((await res.json()) as { json: { code: string } }).json.code).toBe('TENANT_BUSY');
    expect(await usageOf(tenant.tenantId)).toEqual({ api_calls: 1 });
  });
});
