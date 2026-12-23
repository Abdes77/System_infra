// TENANT_MOVING on the portal API (docs/design/part-30.md 2.4 and 4.1; review of the TS6A merge of
// main, which brought the portal in): the portal's transactions pass `hosting.enter` like the
// member API's, so a portal request its tenant's database refuses (`read_only` for a write,
// `incoming`, `restored`, `moved`) answers `503 TENANT_MOVING` with `{ retryAfterSeconds: 30 }` and
// `Retry-After: 30`, never a 500 and never reported, whether the refusal met the session read
// (outside a handler), a sign-in route or a handler; a `DatabaseMismatchError` stays the internal
// error, is reported and writes the one `db.mismatch` line. Each case sets the hosting row of this
// file's tenant only and removes it afterwards.
import {
  DatabaseMismatchError,
  TenantMovedError,
  TenantMovingError,
  TenantNotHostedError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import type { Router } from '@orpc/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalProcedures } from '../../src/portal/procedures.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import { portalApp, portalSignIn, seedPortalUser, type TestSession } from '../../src/testing.ts';

let tenantId = '';
let host = '';
let email = '';
let session: TestSession;

beforeAll(async () => {
  const tenant = await createTestTenant();
  tenantId = tenant.tenantId;
  email = `visitor-${newId().slice(-10)}@portal-moving.test`;
  await seedPortalUser({ tenantId, email, name: 'Visitor' });
  host = portalHostFor(tenant.subdomain);
  session = await portalSignIn(email, host);
});

/** Sets the hosting row of the file's tenant (null removes it), as the move tools do. */
async function setState(state: string | null, movedTo: string | null = null): Promise<void> {
  await withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [tenantId, state, movedTo]),
  );
}

afterEach(async () => {
  vi.restoreAllMocks();
  await setState(null);
});

afterAll(async () => {
  await setState(null);
  if (tenantId) await purgeTenant(tenantId);
});

function post(
  app: ReturnType<typeof portalApp>,
  path: string,
  body: unknown,
  cookie: string | null = session.cookie,
): Promise<Response> {
  return app.fetch(
    new Request(`https://${host}${path}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        ...(cookie === null ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    }),
  );
}

const me = (app: ReturnType<typeof portalApp>): Promise<Response> =>
  post(app, '/api/rpc/portal/me', {});

async function expectMoving(res: Response): Promise<void> {
  const text = await res.text();
  expect(res.status, text).toBe(503);
  expect(res.headers.get('retry-after')).toBe('30');
  // Never cached: `no-store` outside a handler, the portal's `private, no-store` inside one.
  expect(res.headers.get('cache-control')).toMatch(/(^|, )no-store$/);
  const body = JSON.parse(text) as { json: { code: string; defined: boolean; data: unknown } };
  expect(body.json.code).toBe('TENANT_MOVING');
  expect(body.json.defined).toBe(true);
  expect(body.json.data).toEqual({ retryAfterSeconds: 30 });
  // Nothing of the tenant's databases is in the answer.
  expect(text).not.toMatch(/database|main|elsewhere/i);
}

describe('a portal request its tenant database refuses', () => {
  it('answers TENANT_MOVING when the session read is refused (restored, incoming, moved), not reported', async () => {
    const report = vi.fn();
    const app = portalApp({ reportError: report });
    // The first call reads the runtime and the settings, which the app then keeps.
    expect((await me(app)).status).toBe(200);
    for (const [state, movedTo] of [
      ['restored', null],
      ['incoming', null],
      ['moved', 'elsewhere'],
    ] as const) {
      await setState(state, movedTo);
      await expectMoving(await me(app));
    }
    expect(report).not.toHaveBeenCalled();
    // Served again once the database serves the tenant.
    await setState(null);
    expect((await me(app)).status).toBe(200);
  });

  it('read_only: a read is answered, a sign-in start (a write, outside the procedures) is TENANT_MOVING', async () => {
    const report = vi.fn();
    const app = portalApp({ reportError: report });
    expect((await me(app)).status).toBe(200);
    await setState('read_only');
    const read = await me(app);
    expect(read.status, await read.clone().text()).toBe(200);
    expect(read.headers.get('retry-after')).toBeNull();
    // The start issues a code for a known address: one commitChange, refused by the database.
    await expectMoving(await post(app, '/api/portal/signin/start', { email }, null));
    expect(report).not.toHaveBeenCalled();
  });

  it('answers TENANT_MOVING for a refusal thrown inside a handler, in all three kinds', async () => {
    const report = vi.fn();
    let mode: 'moved' | 'moving' | 'not_hosted' = 'moved';
    const router = portalImpl.router({
      portal: {
        ...portalProcedures,
        me: portalImpl.portal.me.handler(async () => {
          if (mode === 'moved') throw new TenantMovedError(tenantId, 'a', 'b');
          if (mode === 'moving') throw new TenantMovingError(tenantId, 'a');
          throw new TenantNotHostedError(tenantId, 'a');
        }),
      },
    });
    const app = portalApp({
      reportError: report,
      router: router as unknown as Router<never, PortalContext>,
    });
    for (mode of ['moved', 'moving', 'not_hosted'] as const) {
      await expectMoving(await me(app));
    }
    expect(report).not.toHaveBeenCalled();
  });

  it('keeps a database mismatch the internal error, reported once, with one log line of ids', async () => {
    const report = vi.fn();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const router = portalImpl.router({
      portal: {
        ...portalProcedures,
        me: portalImpl.portal.me.handler(async () => {
          throw new DatabaseMismatchError('routed-db', 'own-db');
        }),
      },
    });
    const app = portalApp({
      reportError: report,
      router: router as unknown as Router<never, PortalContext>,
    });
    const res = await me(app);
    expect(res.status).toBe(500);
    expect(res.headers.get('retry-after')).toBeNull();
    expect(await res.text()).not.toMatch(/routed-db|own-db/);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report.mock.calls[0]?.[0]).toBeInstanceOf(DatabaseMismatchError);
    const lines = log.mock.calls.map((call) => call.join(' ')).filter((l) => l.startsWith('db.'));
    expect(lines).toEqual(['db.mismatch {"routed":"routed-db","own":"own-db"}']);
  });
});
