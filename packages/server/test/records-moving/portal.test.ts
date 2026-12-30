// TS10BS02: a write of a record type that is being moved, on the portal API: the same answer as on
// the member API, from a portal procedure and from a route outside `/api/rpc`. The portal writes no
// record today, so the procedure and the route are the test's.

import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { RecordTypeMovingError } from '@erp/records';
import type { Router } from '@orpc/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalProcedures } from '../../src/portal/procedures.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';
import { jsonOf, movingAnswer, rpcRequest } from './support.ts';

const TYPE = '0190a0b0-0000-7000-8000-000000000002';

// One route more than the portal has: `createPortalApp` mounts this list.
vi.mock('../../src/portal/routes/index.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/portal/routes/index.ts')>();
  const moving: (typeof real.portalRoutes)[number] = {
    name: 'moving',
    stage: 'open',
    mount: (app) =>
      void app.get('/api/portal/moving', () => {
        throw new RecordTypeMovingError(TYPE);
      }),
  };
  return { ...real, portalRoutes: [...real.portalRoutes, moving] };
});

const report = vi.fn();
let tenantId: string;
let host: string;
let cookie: string;

beforeAll(async () => {
  const tenant = await createTestTenant();
  tenantId = tenant.tenantId;
  host = portalHostFor(tenant.subdomain);
  const email = `visitor-${newId().slice(-10)}@portal-moving.test`;
  await seedPortalUser({ tenantId, email, name: 'Visitor' });
  cookie = (await portalSignIn(email, host)).cookie;
}, 30_000);
afterAll(async () => {
  if (tenantId) await purgeTenant(tenantId);
});
beforeEach(() => {
  report.mockClear();
});

/** The portal API with `portal.me` replaced by a handler that throws `error`. */
const throwing = (error: (errors: { UNAUTHENTICATED: () => Error }) => unknown) =>
  portalApp({
    reportError: report,
    router: portalImpl.router({
      portal: {
        ...portalProcedures,
        me: portalImpl.portal.me.handler(async ({ errors }) => {
          throw error(errors as never);
        }),
      },
    }) as unknown as Router<never, PortalContext>,
  });

async function expectMoving(res: Response) {
  expect(await jsonOf(res)).toEqual(movingAnswer(TYPE));
  expect(res.status).toBe(503);
  expect(res.headers.get('Retry-After')).toBe('5');
  expect(report).not.toHaveBeenCalled();
}

describe('RECORD_TYPE_MOVING on the portal API', () => {
  it('the portal answers the same 503', async () => {
    const app = throwing(() => new RecordTypeMovingError(TYPE));
    await expectMoving(await app.fetch(rpcRequest(host, 'portal/me', cookie)));
  });

  it('another 503 is still reported (the portal)', async () => {
    const app = throwing((errors) =>
      (errors as unknown as Record<string, (o: unknown) => Error>).AI_UNAVAILABLE?.({
        data: { reason: 'provider' },
      }),
    );
    const res = await app.fetch(rpcRequest(host, 'portal/me', cookie));
    expect(await jsonOf(res)).toMatchObject({ code: 'AI_UNAVAILABLE' });
    expect(res.status).toBe(503);
    expect(res.headers.get('Retry-After')).toBeNull();
    expect(report).toHaveBeenCalledTimes(1);
  });

  it('a route outside RPC answers it in both apps, not reported (the portal)', async () => {
    const app = portalApp({ reportError: report });
    await expectMoving(await app.fetch(new Request(`https://${host}/api/portal/moving`)));
  });
});
