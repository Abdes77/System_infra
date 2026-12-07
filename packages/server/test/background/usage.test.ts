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
    expect(calls[0]).toEqual([
      { tenantId: a.tenantId, day: today(), metric: 'api_calls', value: 1 },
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

  it('adds to usage_daily through the real usage_add', async () => {
    const app = testApp({ routes });
    await get(app, b.host, '/api/ok');
    await get(app, b.host, '/api/boom');
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select value from platform.usage_daily where tenant_id = $1 and metric = 'api_calls' and day = $2`,
        [b.tenantId, today()],
      ),
    );
    expect(rows.map((r) => Number(r.value))).toEqual([2]);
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
