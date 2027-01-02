// The quotas (T06CS04, docs/design/part-06.md 2.12 and 4.2): the three quotas of track T06C, the
// `now` and `month` periods across a month boundary, the 60-second usage cache with an injected
// clock and reader, what this process wrote added to it (through the usage stage with an injected
// writer), both modes of `checkQuota`, the `402` body through the app, and a tenant's quota that
// never reads another tenant's usage.
import { QUOTA_SITES } from '@erp/api-contract';
import { platformApi, type UsageItem, type UsageNow } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { ORPCError } from '@orpc/server';
import { Hono } from 'hono';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkQuota,
  definedQuotas,
  defineQuota,
  noteLocalUsage,
  QUOTA_USAGE_TTL_MS,
  quotaByKey,
  quotaLimit,
  quotaUsageCache,
  setQuotaUsage,
  usageNow,
} from '../../src/limits/quota.ts';
import type { AppEnv } from '../../src/middleware/context.ts';
import { usageStage } from '../../src/middleware/usage.ts';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { UsageCounters, usageOf } from '../../src/usage.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const T1 = '00000000-0000-4000-8000-000000000001';
const T2 = '00000000-0000-4000-8000-000000000002';

/** A clock at an ISO time that tests move forward. */
function clockAt(iso: string) {
  let t = Date.parse(iso);
  return {
    now: () => t,
    add: (ms: number) => {
      t += ms;
    },
    set: (next: string) => {
      t = Date.parse(next);
    },
  };
}

/** A reader whose rows per tenant the test sets; it counts its calls. */
function fakeReader(rows: Record<string, UsageNow[]> = {}) {
  const calls: string[] = [];
  return {
    calls,
    rows,
    read: async (tenantId: string): Promise<UsageNow[]> => {
      calls.push(tenantId);
      return rows[tenantId] ?? [];
    },
  };
}

const row = (metric: string, latest: number, latestDay: string, monthSum: number): UsageNow => ({
  metric,
  latest,
  latestDay,
  monthSum,
});

const item = (tenantId: string, day: string, metric: string, value: number): UsageItem => ({
  tenantId,
  day,
  metric,
  value,
});

describe('the quotas of track T06C', () => {
  it('defines the three quotas with their metric and period', () => {
    expect(quotaByKey('records.count')).toEqual({
      key: 'records.count',
      metric: 'records',
      period: 'now',
    });
    expect(quotaByKey('storage.bytes')).toEqual({
      key: 'storage.bytes',
      metric: 'storage_bytes',
      period: 'now',
    });
    expect(quotaByKey('ai.tokens_month')).toEqual({
      key: 'ai.tokens_month',
      metric: 'ai_tokens',
      period: 'month',
    });
    // Every quota key of the contract's sites is defined on the server.
    for (const key of Object.keys(QUOTA_SITES)) expect(quotaByKey(key)).toBeDefined();
  });

  it('defineQuota: the same definition again is a no-op; another one for a known key throws', () => {
    const before = definedQuotas().length;
    expect(defineQuota({ key: 'records.count', metric: 'records', period: 'now' })).toBe(
      quotaByKey('records.count'),
    );
    expect(definedQuotas()).toHaveLength(before);
    expect(() => defineQuota({ key: 'records.count', metric: 'rows', period: 'now' })).toThrow(
      /already defined/,
    );
    expect(() => defineQuota({ key: 'records.count', metric: 'records', period: 'month' })).toThrow(
      /already defined/,
    );
  });

  it('a quota without a whole value of 0 or more is no quota, and 0 allows none', () => {
    expect(quotaLimit({}, 'records.count')).toBeNull();
    expect(quotaLimit({ 'records.count': 0 }, 'records.count')).toBe(0);
    expect(quotaLimit({ 'records.count': -3 }, 'records.count')).toBeNull();
    expect(quotaLimit({ 'records.count': 2.5 }, 'records.count')).toBeNull();
    expect(quotaLimit({ 'records.count': 10 }, 'records.count')).toBe(10);
    expect(quotaLimit({ 'storage.bytes': 10_737_418_240 }, 'storage.bytes')).toBe(10_737_418_240);
    // A key with a default in FAIR_USE takes it (`import.rows`: 5,000).
    expect(quotaLimit({}, 'import.rows')).toBe(5000);
  });
});

describe('the usage cache', () => {
  it('reads a tenant once per 60 seconds and only that tenant', async () => {
    const clock = clockAt('2031-03-10T12:00:00Z');
    const reader = fakeReader({
      [T1]: [row('records', 40, '2031-03-10', 400)],
      [T2]: [row('records', 9999, '2031-03-10', 9999)],
    });
    const cache = quotaUsageCache({ read: reader.read, now: clock.now });
    expect((await cache.usageNow(T1)).records?.latest).toBe(40);
    reader.rows[T1] = [row('records', 41, '2031-03-10', 401)];
    clock.add(QUOTA_USAGE_TTL_MS - 1);
    expect((await cache.usageNow(T1)).records?.latest).toBe(40);
    expect(reader.calls).toEqual([T1]);
    clock.add(1);
    expect((await cache.usageNow(T1)).records?.latest).toBe(41);
    expect(reader.calls).toEqual([T1, T1]);
  });

  it('adds what this process wrote since the read, and drops it when the entry is read again', async () => {
    const clock = clockAt('2031-03-10T12:00:00Z');
    const reader = fakeReader({ [T1]: [row('ai_tokens', 100, '2031-03-10', 1000)] });
    const cache = quotaUsageCache({ read: reader.read, now: clock.now });
    // Without an entry nothing is kept: the next read from the database has the write.
    cache.note(T1, [item(T1, '2031-03-10', 'ai_tokens', 5)]);
    expect((await cache.usageNow(T1)).ai_tokens).toEqual({
      latest: 100,
      latestDay: '2031-03-10',
      monthSum: 1000,
    });
    cache.note(T1, [
      item(T1, '2031-03-10', 'ai_tokens', 50),
      // Not a quota's metric, a gauge written with `set`, another tenant's item: left out.
      item(T1, '2031-03-10', 'api_calls', 1),
      { ...item(T1, '2031-03-10', 'ai_tokens', 7000), set: true },
      item(T2, '2031-03-10', 'ai_tokens', 9000),
    ]);
    cache.note(T1, [item(T1, '2031-03-11', 'ai_tokens', 20)]);
    const usage = await cache.usageNow(T1);
    expect(usage.ai_tokens).toEqual({ latest: 20, latestDay: '2031-03-11', monthSum: 1070 });
    expect(usage.api_calls).toBeUndefined();
    // The database has them now; the entry read again holds them once.
    reader.rows[T1] = [row('ai_tokens', 20, '2031-03-11', 1070)];
    clock.add(QUOTA_USAGE_TTL_MS);
    expect((await cache.usageNow(T1)).ai_tokens?.monthSum).toBe(1070);
  });

  it('`month` restarts at a month boundary; `now` keeps the newest day', async () => {
    const clock = clockAt('2031-01-31T23:59:30Z');
    const reader = fakeReader({
      [T1]: [row('ai_tokens', 300, '2031-01-31', 9000), row('records', 70, '2031-01-31', 2100)],
    });
    const cache = quotaUsageCache({ read: reader.read, now: clock.now });
    const january = await cache.usageNow(T1);
    expect(january.ai_tokens?.monthSum).toBe(9000);
    expect(january.records?.latest).toBe(70);
    cache.note(T1, [item(T1, '2031-01-31', 'ai_tokens', 10)]);

    // 40 seconds later it is February: the entry of January is not used, though under 60 s old.
    clock.add(40_000);
    reader.rows[T1] = [row('ai_tokens', 300, '2031-01-31', 0), row('records', 70, '2031-01-31', 0)];
    const february = await cache.usageNow(T1);
    expect(reader.calls).toEqual([T1, T1]);
    expect(february.ai_tokens?.monthSum).toBe(0);
    expect(february.records?.latest).toBe(70);

    // A write of February counts in February's sum and is the newest day's value.
    cache.note(T1, [item(T1, '2031-02-01', 'ai_tokens', 25)]);
    const after = await cache.usageNow(T1);
    expect(after.ai_tokens).toEqual({ latest: 25, latestDay: '2031-02-01', monthSum: 25 });
    expect(after.records?.latest).toBe(70);
  });
});

describe('checkQuota', () => {
  const cacheWith = (rows: UsageNow[]) =>
    quotaUsageCache({ read: fakeReader({ [T1]: rows }).read, now: () => 0 });

  it('resolves under the limit, also for an amount added at once', async () => {
    const cache = cacheWith([row('records', 7, '1970-01-01', 7)]);
    const limits = { 'records.count': 10, 'limits.enforce': 1 };
    await expect(checkQuota({ tenantId: T1, limits, cache }, 'records.count')).resolves.toBe(
      undefined,
    );
    await expect(checkQuota({ tenantId: T1, limits, cache }, 'records.count', 3)).resolves.toBe(
      undefined,
    );
    await expect(
      checkQuota({ tenantId: T1, limits, cache }, 'records.count', 4),
    ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
    // No value: no quota, whatever was used.
    await expect(
      checkQuota({ tenantId: T1, limits: { 'limits.enforce': 1 }, cache }, 'records.count', 1e9),
    ).resolves.toBe(undefined);
  });

  it('enforce throws QUOTA_EXCEEDED { key, used, limit } at the limit', async () => {
    const cache = cacheWith([row('ai_tokens', 10, '1970-01-01', 500)]);
    const limits = { 'ai.tokens_month': 500, 'limits.enforce': 1 };
    const error = await checkQuota({ tenantId: T1, limits, cache }, 'ai.tokens_month').catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(ORPCError);
    expect(error).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      status: 402,
      data: { key: 'ai.tokens_month', used: 500, limit: 500 },
    });
  });

  it('observe resolves and counts over.<key> in the request, or writes it outside one', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const cache = cacheWith([row('storage_bytes', 2048, '1970-01-01', 2048)]);
    const limits = { 'storage.bytes': 1024, 'limits.enforce': 0 };
    const usage = new UsageCounters();
    await expect(checkQuota({ tenantId: T1, limits, usage, cache }, 'storage.bytes')).resolves.toBe(
      undefined,
    );
    expect(usage.items(T1, new Date(0))).toEqual([
      { tenantId: T1, day: '1970-01-01', metric: 'over.storage.bytes', value: 1 },
    ]);
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({ msg: 'limit.over', tenantId: T1, key: 'storage.bytes' }),
    );
    // Without a limits.enforce value the environment decides; unset observes.
    vi.stubEnv('LIMITS_ENFORCE', '');
    await expect(
      checkQuota(
        { tenantId: T1, limits: { 'storage.bytes': 1024 }, usage, cache },
        'storage.bytes',
      ),
    ).resolves.toBe(undefined);
    vi.stubEnv('LIMITS_ENFORCE', '1');
    await expect(
      checkQuota(
        { tenantId: T1, limits: { 'storage.bytes': 1024 }, usage, cache },
        'storage.bytes',
      ),
    ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });

  it('an unknown quota key throws', async () => {
    await expect(
      checkQuota({ tenantId: T1, limits: {}, cache: cacheWith([]) }, 'nope.quota'),
    ).rejects.toThrow(/not defined/);
  });
});

describe('readers at once (parallel jobs)', () => {
  it('one reading for all who ask meanwhile: a slower one never drops what was written since', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const answers: (() => void)[] = [];
    const cache = quotaUsageCache({
      read: () =>
        new Promise((resolve) => {
          answers.push(() => resolve([row('ai_tokens', 10, today, 10)]));
        }),
    });
    const all = Array.from({ length: 20 }, () => cache.usageNow(T1));
    answers[0]?.();
    await all[0];
    cache.note(T1, [item(T1, today, 'ai_tokens', 5)]);
    // The other readings of the same moment end only now, with what they saw before the write.
    for (const answer of answers.slice(1)) answer();
    await Promise.all(all);
    expect((await cache.usageNow(T1)).ai_tokens?.monthSum).toBe(15);
    expect(answers).toHaveLength(1);
  });

  it('two tenants who ask at once each get their own figure', async () => {
    const answers = new Map<string, () => void>();
    const cache = quotaUsageCache({
      read: (tenantId) =>
        new Promise((resolve) => {
          const sum = tenantId === T1 ? 500 : 7;
          answers.set(tenantId, () => resolve([row('ai_tokens', sum, '2026-01-01', sum)]));
        }),
    });
    const both = [cache.usageNow(T1), cache.usageNow(T2)];
    await vi.waitFor(() => expect([...answers.keys()]).toEqual([T1, T2]));
    for (const answer of answers.values()) answer();
    expect((await Promise.all(both)).map((u) => u.ai_tokens?.monthSum)).toEqual([500, 7]);
  });

  it('a reading that never ends fails for who waits, and the next one asks again', async () => {
    let calls = 0;
    let late = () => {};
    const cache = quotaUsageCache({
      readLimitMs: 20,
      read: () => {
        calls += 1;
        if (calls > 1) return Promise.resolve([row('ai_tokens', 10, '2026-01-01', 10)]);
        return new Promise((resolve) => {
          late = () => resolve([row('ai_tokens', 1, '2026-01-01', 1)]);
        });
      },
    });
    const both = await Promise.allSettled([cache.usageNow(T1), cache.usageNow(T1)]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect((await cache.usageNow(T1)).ai_tokens?.monthSum).toBe(10);
    // Its answer, come after all, does not replace the newer one.
    late();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect((await cache.usageNow(T1)).ai_tokens?.monthSum).toBe(10);
    expect(calls).toBe(2);
  });

  it('a reading that answered in time leaves no timer behind', async () => {
    vi.useFakeTimers();
    try {
      const cache = quotaUsageCache({ read: async () => [row('ai_tokens', 1, '2026-01-01', 1)] });
      await cache.usageNow(T1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a reading that failed is not kept: the next one asks again', async () => {
    let calls = 0;
    const cache = quotaUsageCache({
      read: async () => {
        calls += 1;
        if (calls === 1) throw new Error('away');
        return [row('ai_tokens', 10, '2026-01-01', 10)];
      },
    });
    const both = await Promise.allSettled([cache.usageNow(T1), cache.usageNow(T1)]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect((await cache.usageNow(T1)).ai_tokens?.monthSum).toBe(10);
    expect(calls).toBe(2);
  });
});

describe('the usage stage adds what it wrote to the quota usage (injected writer)', () => {
  /** A Hono app of a tenant's host with the usage stage and one handler adding `ai_tokens`. */
  function stageApp(tenantId: string, write: (batch: UsageItem[]) => Promise<void>) {
    const app = new Hono<AppEnv>();
    app.use('*', (c, next) => {
      c.set('host', { tenant: { id: tenantId } } as AppEnv['Variables']['host']);
      return next();
    });
    app.use('*', usageStage(write));
    app.post('/api/ask', (c) => {
      usageOf(c.req.raw)?.add('ai_tokens', 120);
      return c.json({ ok: true });
    });
    return app;
  }

  it('a successful write is added; a failed one is not', async () => {
    // The stage dates its items with the real clock, so the cache runs on it too.
    const today = new Date().toISOString().slice(0, 10);
    const reader = fakeReader({ [T1]: [row('ai_tokens', 0, today, 1000)] });
    const was = setQuotaUsage(quotaUsageCache({ read: reader.read }));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await usageNow(T1)).ai_tokens?.monthSum).toBe(1000);
      const written: UsageItem[][] = [];
      const ok = stageApp(T1, async (batch) => {
        written.push(batch);
      });
      expect((await ok.request('/api/ask', { method: 'POST' })).status).toBe(200);
      expect(written.flat().map((i) => i.metric)).toEqual(['api_calls', 'ai_tokens']);
      const expected = 1120;
      expect((await usageNow(T1)).ai_tokens).toEqual({
        latest: 120,
        latestDay: today,
        monthSum: expected,
      });

      const failing = stageApp(T1, async () => {
        throw new Error('down');
      });
      expect((await failing.request('/api/ask', { method: 'POST' })).status).toBe(200);
      expect((await usageNow(T1)).ai_tokens?.monthSum).toBe(expected);

      // `noteLocalUsage` is what the stage calls: dated in the entry's month, it counts.
      noteLocalUsage(T1, [item(T1, today, 'ai_tokens', 30)]);
      expect((await usageNow(T1)).ai_tokens?.monthSum).toBe(expected + 30);
      expect(reader.calls).toEqual([T1]);
    } finally {
      setQuotaUsage(was);
    }
  });
});

describe('the quota on the request path', () => {
  const email = (prefix: string): string => `${unique(prefix)}@example.test`;
  const today = (): string => new Date().toISOString().slice(0, 10);

  /** A tenant with these limits laid over its plan's and `records` measured at `records`. */
  async function tenantWith(limits: Record<string, number>, records: number) {
    const owner = email('owner');
    const tenant = await seedTenant({ subdomain: unique('q'), plan: 'standard', users: [owner] });
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
         on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
        [tenant.tenantId, JSON.stringify(limits)],
      ),
    );
    await platformApi().usage_add([
      { tenantId: tenant.tenantId, day: today(), metric: 'records', value: records, set: true },
    ]);
    const session = await signInAs(owner, tenant.host);
    return { tenant, session };
  }

  const create = { typeId: 'no-such-type', values: {} };

  it('enforce: 402 QUOTA_EXCEEDED { key, used, limit } at the limit; under it the handler answers', async () => {
    // Above 5,000, where the measured number counts.
    const full = await tenantWith({ 'records.count': 6000, 'limits.enforce': 1 }, 6000);
    const app = testApp({ usage: async () => {} });
    const refused = await app.as(full.session, full.tenant.host).call('records.create', create);
    expect(refused.status).toBe(402);
    expect(refused.data).toMatchObject({
      defined: true,
      code: 'QUOTA_EXCEEDED',
      status: 402,
      data: { key: 'records.count', used: 6000, limit: 6000 },
    });
    // A procedure without the quota is not refused.
    expect((await app.as(full.session, full.tenant.host).call('me.get', {})).status).toBe(200);

    const room = await tenantWith({ 'records.count': 6000, 'limits.enforce': 1 }, 5999);
    const passed = await app.as(room.session, room.tenant.host).call('records.create', create);
    expect(passed.status).not.toBe(402);
  });

  it('observe: the call goes through and over.records.count is in the request usage', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const full = await tenantWith({ 'records.count': 3, 'limits.enforce': 0 }, 5);
    const written: UsageItem[] = [];
    const app = testApp({
      usage: async (batch) => {
        written.push(...batch);
      },
    });
    const res = await app.as(full.session, full.tenant.host).call('records.create', create);
    expect(res.status).not.toBe(402);
    expect(written).toContainEqual(
      expect.objectContaining({
        tenantId: full.tenant.tenantId,
        metric: 'over.records.count',
        value: 1,
      }),
    );
  });

  it("a tenant's quota never reads another tenant's usage", async () => {
    const heavy = await tenantWith({}, 1_000_000);
    const light = await tenantWith({ 'records.count': 10, 'limits.enforce': 1 }, 4);
    const usage = await usageNow(light.tenant.tenantId);
    expect(usage.records?.latest).toBe(4);
    expect(JSON.stringify(usage)).not.toContain('1000000');
    await expect(
      checkQuota(
        { tenantId: light.tenant.tenantId, limits: { 'records.count': 10, 'limits.enforce': 1 } },
        'records.count',
      ),
    ).resolves.toBe(undefined);
    const app = testApp({ usage: async () => {} });
    const res = await app.as(light.session, light.tenant.host).call('records.create', create);
    expect(res.status).not.toBe(402);
    expect((await usageNow(heavy.tenant.tenantId)).records?.latest).toBe(1_000_000);
  });
});
