// `GET /api/audit/export` under the checks `authorizeProcedure` shares with `/api/rpc` since main's
// limits and sign-in work was merged into it (T12G merge of main): the request buckets of tenant and
// person, a session whose sign-in methods were switched off, and the cap on database work. A refused
// export leaves no `audit.export` row. The wait of the cap is shortened with the test seam.
import { AUDIT_LOG_SOURCE, getTenantDb, TenantBusyError, tenantWorkInUse } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryRateStore, rateKey } from '../../src/limits/rate.ts';
import { AUDIT_EXPORT_PAGE } from '../../src/routes/audit-export.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { inTenant } from '../print/support.ts';
import { crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const DAY = 86_400_000;

beforeEach(() => setTenantWorkWaitMs(100));
afterEach(() => {
  setTenantWorkWaitMs(null);
  vi.unstubAllEnvs();
});

/** A workspace that holds `audit.log`, with these limits laid over its plan's. */
async function workspaceWith(limits: Record<string, number>): Promise<Workspace> {
  const ws = await crmWorkspace('standard');
  await overrideFeatures(ws.tenantId, { 'audit.log': true });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = limits || $2::jsonb
        where tenant_id = $1::uuid`,
      [ws.tenantId, JSON.stringify(limits)],
    ),
  );
  return ws;
}

const exportOf = (app: ReturnType<typeof testApp>, ws: Workspace): Promise<Response> => {
  const window = new URLSearchParams({
    from: new Date(Date.now() - DAY).toISOString(),
    to: new Date(Date.now() + DAY).toISOString(),
    format: 'jsonl',
  });
  return Promise.resolve(
    app.as(ws.members.admin.session, ws.host).get(`/api/audit/export?${window}`),
  );
};

const exportRows = (ws: Workspace) =>
  inTenant(
    ws.tenantId,
    `select a.id from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action = 'audit.export'`,
    [ws.tenantId],
  );

const errorOf = async (res: Response) =>
  ((await res.json()) as { json: { code: string; data?: unknown } }).json;

/**
 * A transaction of the tenant that holds its place until `release()`, which a caller calls in a
 * `finally`. It has the place when this resolves; one that ends before that throws here at once,
 * and one that ends before its release (its time limit, a lost connection) throws at the release.
 */
async function hold(tenantId: string) {
  let release = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = () => {};
  const running = new Promise<void>((resolve) => {
    started = resolve;
  });
  const done = getTenantDb(tenantId).read(async () => {
    started();
    await until;
  });
  // Its failure is told by the race or by the release, never as an unhandled error of the run.
  done.catch(() => {});
  await Promise.race([running, done]);
  return async () => {
    release();
    await done;
  };
}

describe('GET /api/audit/export under the limits of /api/rpc', () => {
  it('charges the tenant and the person, and is refused with an empty bucket', async () => {
    const ws = await workspaceWith({ 'rate.user': 2, 'limits.enforce': 1 });
    const store = memoryRateStore({ now: () => 1_000_000 });
    const app = testApp({ rateStore: store });
    for (const remaining of ['1', '0']) {
      const res = await exportOf(app, ws);
      expect(res.status).toBe(200);
      expect(res.headers.get('RateLimit-Limit')).toBe('2');
      expect(res.headers.get('RateLimit-Remaining')).toBe(remaining);
      await res.text();
    }
    const refused = await exportOf(app, ws);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('60');
    expect(refused.headers.get('RateLimit-Remaining')).toBe('0');
    expect(refused.headers.get('cache-control')).toBe('no-store');
    expect(await errorOf(refused)).toMatchObject({
      code: 'RATE_LIMITED',
      data: { scope: 'user', retryAfterSeconds: 60 },
    });
    expect(store.peek(rateKey(ws.tenantId), 6000).remaining).toBe(5997);
    expect(await exportRows(ws)).toHaveLength(2);
  }, 60_000);

  it('is 401 for a session whose sign-in methods were switched off, before any bucket', async () => {
    const ws = await workspaceWith({ 'limits.enforce': 1 });
    await withConn('migrator', 'platform', (c) =>
      c.query(`update auth.session set methods = '{password}' where user_id = $1::uuid`, [
        ws.members.admin.userId,
      ]),
    );
    vi.stubEnv('SIGNIN_METHODS', '');
    const store = memoryRateStore();
    const app = testApp({ rateStore: store });
    const res = await exportOf(app, ws);
    expect([res.status, (await errorOf(res)).code]).toEqual([401, 'UNAUTHENTICATED']);
    expect(res.headers.get('RateLimit-Limit')).toBeNull();
    expect(store.size()).toBe(0);
    expect(await exportRows(ws)).toEqual([]);
  }, 60_000);

  it('answers 429 TENANT_BUSY when the cap on database work refuses it, and reports nothing', async () => {
    const ws = await workspaceWith({ 'db.concurrent': 1, 'limits.enforce': 1 });
    const report = vi.fn();
    const app = testApp({ reportError: report });
    // The first call sets the tenant's cap.
    const first = await exportOf(app, ws);
    expect(first.status).toBe(200);
    await first.text();
    const release = await hold(ws.tenantId);
    let busy: Response;
    try {
      busy = await exportOf(app, ws);
    } finally {
      await release();
    }
    expect(busy.status).toBe(429);
    expect(busy.headers.get('Retry-After')).toBe('1');
    expect(busy.headers.get('RateLimit-Limit')).not.toBeNull();
    expect(busy.headers.get('content-disposition')).toBeNull();
    expect((await errorOf(busy)).code).toBe('TENANT_BUSY');
    expect(report).not.toHaveBeenCalled();
    expect(await exportRows(ws)).toHaveLength(1);
  }, 60_000);

  it('breaks off when the cap refuses a later page, and reports nothing', async () => {
    const ws = await workspaceWith({ 'db.concurrent': 1, 'limits.enforce': 1 });
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id, detail)
         select $1::uuid, r.id::uuid, now(), 'export.test.bulk', 'test', 'x', '{}'::jsonb
           from jsonb_array_elements_text($2::jsonb) as r(id)`,
        [ws.tenantId, JSON.stringify(Array.from({ length: AUDIT_EXPORT_PAGE + 5 }, newId))],
      );
      await c.query('commit');
    });
    const report = vi.fn();
    const res = await exportOf(testApp({ reportError: report }), ws);
    expect(res.status).toBe(200);
    // The export reads a page only when its caller asks for one. The first is taken here, so the
    // next one asked for is the later page, and by then the hold has the tenant's only place.
    const body = (res.body as ReadableStream<Uint8Array>).getReader();
    const first = new TextDecoder().decode((await body.read()).value);
    expect(first.trimEnd().split('\n')).toHaveLength(AUDIT_EXPORT_PAGE);
    expect(tenantWorkInUse(ws.tenantId)).toBe(0);
    const release = await hold(ws.tenantId);
    try {
      expect(tenantWorkInUse(ws.tenantId)).toBe(1);
      await expect(body.read()).rejects.toThrow(TenantBusyError);
      expect(tenantWorkInUse(ws.tenantId)).toBe(1);
    } finally {
      await release();
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(report).not.toHaveBeenCalled();
  }, 60_000);
});
