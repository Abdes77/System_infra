// `SERVICE_UNAVAILABLE` on the portal API (docs/design/part-31.md 2.10; TS7A, merge of main): while the
// database refuses its connections the portal answers as the member API does, 503 with the
// contract's body and `Retry-After: 60`, reported once: on the host and the gate before a route
// ran, on a route outside the procedures (bootstrap, both sign-in steps, sign-out), in the session
// read and in a handler. A failure inside a transaction that had started stays a 500, and a
// refusal of the tenant's cap on database work stays a 429 (tenant-busy.test.ts).
import { createServer } from 'node:net';
import type { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, dbUrlEnv, purgeTenant } from '@erp/db/testing';
import type { Router } from '@orpc/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';

let tenant: Awaited<ReturnType<typeof createTestTenant>>;
let host: string;
let session: Awaited<ReturnType<typeof portalSignIn>>;
const email = `visitor-${newId().slice(-10)}@portal-unavailable.test`;

beforeAll(async () => {
  tenant = await createTestTenant();
  await seedPortalUser({ tenantId: tenant.tenantId, email, name: 'Visitor' });
  host = portalHostFor(tenant.subdomain);
  session = await portalSignIn(email, host);
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
});

/** Points the client role's connections of `target` at a port nothing listens on. */
async function refuse(target: 'platform' | 'tenant'): Promise<void> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  const url = `postgres://erp_client:x@127.0.0.1:${port}/x`;
  for (const [name, value] of Object.entries(dbUrlEnv(target, { url }, 'client'))) {
    vi.stubEnv(name, value);
  }
}

function request(route: string, body?: unknown): Request {
  const [method, path] = route.split(' ') as [string, string];
  return new Request(`https://${host}/api/${path}`, {
    method,
    headers: {
      origin: `https://${host}`,
      cookie: session.cookie,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** An app whose caches (runtime, settings) are filled, with what it reports. */
async function warmApp(router?: unknown) {
  const reported: { code?: string }[] = [];
  const app = portalApp({
    reportError: (error) => void reported.push(error as never),
    startMinMs: 0,
    ...(router ? { router: router as Router<never, PortalContext> } : {}),
  });
  const warm = await app.fetch(request('GET portal/bootstrap'));
  expect(warm.status).toBe(200);
  return { app, reported };
}

async function expectUnavailable(res: Response, reported: { code?: string }[]): Promise<void> {
  const text = await res.text();
  expect(res.status, text).toBe(503);
  expect(res.headers.get('retry-after')).toBe('60');
  expect(res.headers.getSetCookie()).toEqual([]);
  expect((JSON.parse(text) as { json: unknown }).json).toEqual({
    defined: true,
    code: 'SERVICE_UNAVAILABLE',
    status: 503,
    message: 'Service briefly unavailable',
    data: { retryAfterSeconds: 60 },
  });
  expect(text).not.toMatch(/postgres|127\.0\.0\.1|ECONN/);
  expect(reported.map((e) => e.code)).toEqual(['ECONNREFUSED']);
}

describe('SERVICE_UNAVAILABLE on the portal API', () => {
  it('the host that cannot be looked up', async () => {
    await refuse('platform');
    const reported: { code?: string }[] = [];
    const app = portalApp({ reportError: (error) => void reported.push(error as never) });
    await expectUnavailable(await app.fetch(request('POST rpc/portal/me', {})), reported);
  });

  it.each([
    ['POST rpc/portal/me', {}],
    ['POST portal/signin/start', { email }],
    ['POST portal/signin/verify', { challengeId: newId(), code: '123456' }],
    ['POST portal/signout', {}],
  ] as const)('%s, without the tenant database', async (route, body) => {
    const { app, reported } = await warmApp();
    await refuse('tenant');
    await expectUnavailable(await app.fetch(request(route, body)), reported);
    vi.unstubAllEnvs();
    // The session still works: a sign-out that could not run is no sign-out.
    expect((await app.as(session, host).call('portal.me')).status).toBe(200);
  });

  it('a handler: a lost connection is a 503, one lost inside a started transaction a 500', async () => {
    const handler = (run: (db: ReturnType<typeof getTenantDb>) => Promise<unknown>) =>
      portalImpl.router({
        portal: {
          me: portalImpl.portal.me.handler(async ({ context }) => {
            await run(context.db);
            throw new Error('not reached');
          }),
        },
      } as never);
    const lost = await warmApp(
      handler(async (db) => {
        await refuse('tenant');
        await db.read((tx) => tx.query('select 1'));
      }),
    );
    await expectUnavailable(await lost.app.fetch(request('POST rpc/portal/me', {})), lost.reported);
    vi.unstubAllEnvs();
    const started = await warmApp(
      handler((db) => db.read((tx) => tx.query('select pg_terminate_backend(pg_backend_pid())'))),
    );
    const res = await started.app.fetch(request('POST rpc/portal/me', {}));
    expect([res.status, res.headers.get('retry-after')]).toEqual([500, null]);
  });
});
