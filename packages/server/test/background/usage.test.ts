// Usage counting per request, and the files route.
import { getTenantDb, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { storeFile } from '../../src/adapters/index.ts';
import type { AppEnv } from '../../src/middleware/context.ts';
import { usageStage } from '../../src/middleware/usage.ts';
import type { RouteModule } from '../../src/routes/index.ts';
import { testApp } from '../../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const today = () => new Date().toISOString().slice(0, 10);

const routes: RouteModule[] = [
  {
    name: 'probe',
    stage: 'host',
    mount: (a) => {
      a.get('/api/ok', (c) => c.json({ ok: true }));
      a.get('/api/boom', () => {
        throw new Error('boom');
      });
      a.get('/api/unavailable', (c) => c.json({ down: true }, 503));
      a.get('/api/forbidden', (c) => c.json({ no: true }, 403));
    },
  },
];

let a: TestTenant;
let b: TestTenant;
beforeAll(async () => {
  a = await createTestTenant();
  b = await createTestTenant();
});
afterAll(async () => {
  await purgeTenant(a.tenantId);
  await purgeTenant(b.tenantId);
});

const get = (app: ReturnType<typeof testApp>, host: string, path: string) =>
  app.fetch(new Request(`https://${host}${path}`));

describe('usage counting', () => {
  it('one request produces exactly one usage_add call with api_calls = 1', async () => {
    const calls: UsageItem[][] = [];
    const app = testApp({ routes, usage: async (batch) => void calls.push(batch) });
    expect((await get(app, a.host, '/api/ok')).status).toBe(200);
    expect(calls).toEqual([
      [{ tenantId: a.tenantId, day: today(), metric: 'api_calls', value: 1 }],
    ]);
  });

  it('writes one call also when the handler fails, and a failed write never fails the request', async () => {
    const calls: UsageItem[][] = [];
    const app = testApp({ routes, usage: async (batch) => void calls.push(batch) });
    expect((await get(app, a.host, '/api/boom')).status).toBe(500);
    expect(calls).toHaveLength(1);
    // The answer is a 500, so the one batch also carries `api_errors` (T11BS03).
    expect(calls[0]).toEqual([
      { tenantId: a.tenantId, day: today(), metric: 'api_calls', value: 1 },
      { tenantId: a.tenantId, day: today(), metric: 'api_errors', value: 1 },
    ]);

    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = testApp({
      routes,
      usage: async () => {
        throw new Error('database down');
      },
    });
    expect((await get(failing, a.host, '/api/ok')).status).toBe(200);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('a 5xx answer adds api_errors in the same batch; 2xx and 4xx answers add api_calls only', async () => {
    const day = today();
    const calls: UsageItem[][] = [];
    const app = testApp({ routes, usage: async (batch) => void calls.push(batch) });
    const statuses: number[] = [];
    for (const path of ['/api/ok', '/api/missing', '/api/forbidden', '/api/unavailable']) {
      statuses.push((await get(app, a.host, path)).status);
    }
    expect(statuses).toEqual([200, 404, 403, 503]);
    const calls1 = { tenantId: a.tenantId, day, metric: 'api_calls', value: 1 };
    const errors1 = { tenantId: a.tenantId, day, metric: 'api_errors', value: 1 };
    expect(calls).toEqual([[calls1], [calls1], [calls1], [calls1, errors1]]);
  });

  it('a handler that rejects past every error handler counts as an error and is rethrown', async () => {
    const day = today();
    const calls: UsageItem[][] = [];
    const stage = usageStage(async (batch) => void calls.push(batch));
    const request = new Request('https://x.test/api/x');
    const c = {
      get: (key: string) =>
        key === 'host'
          ? { hostname: a.host, scope: 'tenant', tenant: { id: a.tenantId } }
          : undefined,
      req: { raw: request },
      res: new Response(null, { status: 200 }),
    };
    const failure = new Error('thrown');
    await expect(stage(c as never, () => Promise.reject(failure))).rejects.toBe(failure);
    expect(calls).toEqual([
      [
        { tenantId: a.tenantId, day, metric: 'api_calls', value: 1 },
        { tenantId: a.tenantId, day, metric: 'api_errors', value: 1 },
      ],
    ]);
  });

  it('a request without a tenant is not counted, whatever its answer', async () => {
    const calls: UsageItem[][] = [];
    const app = testApp({ routes, usage: async (batch) => void calls.push(batch) });
    await get(app, `app.${process.env.APP_DOMAIN ?? 'erp.test'}`, '/api/boom');
    expect(calls).toEqual([]);
  });

  it('adds to usage_daily through the real usage_add', async () => {
    const day = today();
    const app = testApp({ routes });
    await get(app, b.host, '/api/ok');
    await get(app, b.host, '/api/boom');
    const read = (metric: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query(
          `select value from platform.usage_daily where tenant_id = $1 and metric = $2 and day = $3`,
          [b.tenantId, metric, day],
        ),
      );
    const rows = await read('api_calls');
    expect(rows.map((r) => Number(r.value))).toEqual([2]);
    expect((await read('api_errors')).map((r) => Number(r.value))).toEqual([1]);

    // The day's api_errors row grows by exactly the number of 5xx answers.
    await get(app, b.host, '/api/unavailable');
    await get(app, b.host, '/api/forbidden');
    await get(app, b.host, '/api/missing');
    await get(app, b.host, '/api/boom');
    await get(app, b.host, '/api/ok');
    expect((await read('api_errors')).map((r) => Number(r.value))).toEqual([3]);
    expect((await read('api_calls')).map((r) => Number(r.value))).toEqual([7]);
  });

  it('leaves no timer running after a request', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout');
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const calls: UsageItem[][] = [];
    const bare = new Hono<AppEnv>();
    bare.use('*', async (c, next) => {
      c.set('host', {
        hostname: a.host,
        scope: 'tenant',
        tenant: { id: a.tenantId } as never,
      });
      await next();
    });
    bare.use(
      '*',
      usageStage(async (batch) => void calls.push(batch)),
    );
    bare.get('/x', (c) => c.text('x'));
    await bare.fetch(new Request('https://x.test/x'));
    expect(calls).toHaveLength(1);
    expect(timers).not.toHaveBeenCalled();
    expect(intervals).not.toHaveBeenCalled();
    timers.mockRestore();
    intervals.mockRestore();

    // The whole app, with the real database: the timers alive do not grow with a request.
    const count = () => process.getActiveResourcesInfo().filter((r) => r === 'Timeout').length;
    const app = testApp({ routes });
    await get(app, a.host, '/api/ok');
    const before = count();
    await get(app, a.host, '/api/ok');
    await get(app, a.host, '/api/boom');
    expect(count()).toBeLessThanOrEqual(before);
  });
});

describe('the files route', () => {
  it('a file of tenant A is 404 on tenant B and served on A, also without a session', async () => {
    const id = await storeFile(
      getTenantDb(a.tenantId),
      { userId: null, staffId: newId(), requestId: newId() },
      { kind: 'logo', contentType: 'image/png', bytes: PNG },
    );
    const app = testApp({ usage: async () => {} });
    const ok = await get(app, a.host, `/api/files/${id}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(PNG);
    expect((await get(app, b.host, `/api/files/${id}`)).status).toBe(404);
    expect((await get(app, a.host, `/api/files/${newId()}`)).status).toBe(404);
    expect((await get(app, a.host, '/api/files/not-an-id')).status).toBe(404);
  });
});
