// The scheduled route: secret, budget and cursor, and outbox delivery once; the outbox job drains
// a backlog larger than one batch within the call's budget. The route walks with a cursor of this
// file only (`CURSOR`): the other files that call the route run in parallel on the same test
// database and would otherwise move the shared `cron.sweep` between two calls.
// The walk reads only this file's tenants (`owned`): every active tenant of the shared database
// would make each walk as long as what the other files left there, so the cases would race the
// test time limit against them.
import { commitChange, getTenantDb, platformApi, processOutbox } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enqueueJob } from '../../src/adapters/index.ts';
import { type Budget, type CronJob, outboxJob } from '../../src/cron.ts';
import { CRON_CURSOR, type CronRouteOptions, cronRoute } from '../../src/routes/cron.ts';
import { testApp } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The tenants of this file; the walk of the route sees these and no others. */
const owned = vi.hoisted(() => ({ ids: [] as string[] }));

// `sweep_tenants` and `sweep_region_tenants` answer from `owned`: each id is read through the real
// function (the smallest active id above the one just below it is the id itself while it is
// active), so the route still walks in pages through the platform API, but never reads a tenant
// of another file.
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  /** The UUID just below `id`, in the order of `sweep_tenants`. */
  const below = (id: string): string => {
    const hex = (BigInt(`0x${id.replaceAll('-', '')}`) - 1n).toString(16).padStart(32, '0');
    const parts = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20)];
    return [...parts, hex.slice(20)].join('-');
  };
  return {
    ...real,
    platformApi(...args: Parameters<typeof real.platformApi>) {
      const api = real.platformApi(...args);
      type Sweep = typeof api.sweep_tenants;
      const narrowed =
        (sweep: Sweep): Sweep =>
        async (after, limit) => {
          const page: string[] = [];
          for (const id of [...owned.ids].sort()) {
            if (page.length === limit) break;
            if (after !== null && id <= after) continue;
            const [found] = await sweep(below(id), 1);
            if (found === id) page.push(id);
          }
          return page;
        };
      return {
        ...api,
        sweep_tenants: narrowed(api.sweep_tenants),
        sweep_region_tenants: (region: string, after: string | null, limit: number) =>
          narrowed((a, n) => api.sweep_region_tenants(region, a, n))(after, limit),
      };
    },
  };
});

const SECRET = 'cron-secret-for-tests';
const APP_HOST = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;
const CURSOR = `${CRON_CURSOR}.test-cron-${newId()}`;
/** The route on this file's own cursor. */
const route = (options: CronRouteOptions) => cronRoute({ cursor: CURSOR, ...options });

const call = (app: ReturnType<typeof testApp>, secret?: string) =>
  app.fetch(
    new Request(`https://${APP_HOST}/api/internal/cron`, {
      method: 'POST',
      headers: secret === undefined ? {} : { 'x-cron-secret': secret },
    }),
  );

let tenants: TestTenant[] = [];
beforeAll(async () => {
  vi.stubEnv('CRON_SECRET', SECRET);
  for (let i = 0; i < 4; i++) tenants.push(await createTestTenant());
  owned.ids = tenants.map((t) => t.tenantId);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  owned.ids = [];
  for (const t of tenants) await purgeTenant(t.tenantId);
  tenants = [];
});

/** A job that only acts on the test tenants, so other tests' tenants are left alone. */
function recordingJob(visits: string[], clock: { t: number }, stepMs: number): CronJob {
  const mine = new Set(tenants.map((t) => t.tenantId));
  return {
    name: 'record',
    async run(tenantId) {
      // Only the test tenants cost time; the walk holds no other, and one would be free.
      if (!mine.has(tenantId)) return;
      clock.t += stepMs;
      visits.push(tenantId);
    },
  };
}

describe('the cron route', () => {
  it('refuses a missing or wrong secret', async () => {
    const visits: string[] = [];
    const app = testApp({
      routes: [route({ drain: false, jobs: [recordingJob(visits, { t: 0 }, 0)] })],
    });
    expect((await call(app)).status).toBe(401);
    expect((await call(app, 'wrong')).status).toBe(401);
    expect((await call(app, `${SECRET}x`)).status).toBe(401);
    vi.stubEnv('CRON_SECRET', '');
    expect((await call(app, '')).status).toBe(401);
    vi.stubEnv('CRON_SECRET', SECRET);
    expect(visits).toEqual([]);
  });

  it('two calls with a small budget together process every tenant once', async () => {
    const visits: string[] = [];
    const clock = { t: 1_000 };
    // Every tenant costs 10 ms of a 25 ms budget: a call stops after a few tenants.
    const app = testApp({
      routes: [
        route({
          drain: false,
          jobs: [recordingJob(visits, clock, 10)],
          budgetMs: 25,
          now: () => clock.t,
        }),
      ],
    });
    await platformApi('migrator').job_cursor_set(CURSOR, '');
    let calls = 0;
    let seen = 0;
    for (;;) {
      const res = await call(app, SECRET);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { done: boolean };
      calls++;
      expect(visits.length - seen).toBeLessThanOrEqual(3);
      seen = visits.length;
      if (body.done) break;
      expect(calls).toBeLessThan(20);
    }
    expect(calls).toBeGreaterThanOrEqual(2);
    expect([...visits].sort()).toEqual(tenants.map((t) => t.tenantId).sort());
    // The walk finished, so the cursor is back at the start.
    expect(await platformApi().job_cursor_get(CURSOR)).toBeFalsy();
  });

  it('a second call delivers nothing twice', async () => {
    const mine = new Set(tenants.map((t) => t.tenantId));
    const delivered: string[] = [];
    const handlers = {
      'job.s107': async (e: { id: string }) => void delivered.push(e.id),
    };
    const base = outboxJob(handlers);
    const job: CronJob = {
      name: 'outbox-mine',
      run: (tenantId, budget) =>
        mine.has(tenantId) ? base.run(tenantId, budget) : Promise.resolve(),
    };
    const ids: string[] = [];
    for (const t of tenants) {
      ids.push(
        await commitChange(getTenantDb(t.tenantId), {
          actor: { userId: null, staffId: newId(), requestId: newId() },
          action: 'test.s107',
          object: { kind: 'test', id: newId() },
          authorize: async () => {},
          validate: async () => {},
          apply: async (tx) => enqueueJob(tx, 's107', { n: 1 }),
          audit: () => ({}),
          events: () => [{ topic: 'test.s107', payload: {} }],
        }),
      );
    }
    // The route's clock stands still, so the whole walk fits its budget however slow the machine.
    const app = testApp({ routes: [route({ drain: false, jobs: [job], now: () => 0 })] });
    const run = async () => {
      await platformApi('migrator').job_cursor_set(CURSOR, '');
      const body = (await (await call(app, SECRET)).json()) as { done: boolean; tenants: number };
      expect(body.done).toBe(true);
      // The walk held this file's tenants and no other.
      expect(body.tenants).toBe(tenants.length);
    };
    await run();
    expect(delivered.sort()).toEqual([...ids].sort());
    await run();
    expect(delivered).toHaveLength(ids.length);
  });
});

describe('the outbox job', () => {
  let tenant: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  /** Empties the tenant's outbox, then writes `n` events of `topic` (oldest first). */
  async function backlog(topic: string, n: number): Promise<void> {
    await processOutbox({ handlers: {}, tenantId: tenant.tenantId });
    await commitChange(getTenantDb(tenant.tenantId), {
      actor: { userId: null, staffId: newId(), requestId: newId() },
      action: 'test.backlog',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: () => Array.from({ length: n }, (_, i) => ({ topic, payload: { n: i } })),
    });
  }
  const budget = (expired: boolean): Budget => ({
    remainingMs: () => (expired ? 0 : 20_000),
    expired: () => expired,
  });

  it('delivers a backlog larger than one batch in one call', async () => {
    await backlog('test.backlog', 7);
    const delivered: number[] = [];
    const job = outboxJob(
      { 'test.backlog': async (e) => void delivered.push((e.payload as { n: number }).n) },
      3,
    );
    await job.run(tenant.tenantId, budget(false));
    expect(delivered).toEqual([0, 1, 2, 3, 4, 5, 6]);
    await job.run(tenant.tenantId, budget(false));
    expect(delivered).toHaveLength(7);
  });

  it('takes no further batch once the budget is spent; the next call goes on', async () => {
    await backlog('test.budget', 7);
    const delivered: number[] = [];
    const job = outboxJob(
      { 'test.budget': async (e) => void delivered.push((e.payload as { n: number }).n) },
      3,
    );
    await job.run(tenant.tenantId, budget(true));
    expect(delivered).toEqual([0, 1, 2]);
    await job.run(tenant.tenantId, budget(false));
    expect(delivered).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('tries a failing row once per call and stops', async () => {
    await backlog('test.failing', 4);
    let calls = 0;
    const job = outboxJob(
      {
        'test.failing': async () => {
          calls++;
          throw new Error('handler failed');
        },
      },
      2,
    );
    await job.run(tenant.tenantId, budget(false));
    expect(calls).toBe(4);
    const result = await processOutbox({ handlers: {}, tenantId: tenant.tenantId });
    // The failed rows wait for their retry time, so nothing is due now.
    expect(result).toEqual({ processed: 0, failed: 0 });
  });
});
