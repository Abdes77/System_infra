// The cap on database work on the portal API (design part 6, 2.9 and 2.10, track T06C; design part
// 20, 4.2; tenancy §4.1): the portal's transactions take the same places of their tenant as the
// member API's, so the portal answers a refusal of the cap as the member API does: `429
// TENANT_BUSY` with `retryAfterSeconds` and `Retry-After`, never a 500 and never reported, whether
// the cap refused the session read (outside a handler) or a handler. The cap is the tenant's own
// (`db.concurrent`, `limits.enforce`), set by the gate before the request's first transaction, and
// what it counted in observe is added to the request's usage as `over.db.concurrent`. The wait is
// shortened with the test seam, so nothing here waits 2 seconds. Tenants of this file only.
import { getTenantDb, TenantBusyError, tenantWorkInUse, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, setTenantWorkWaitMs, withConn } from '@erp/db/testing';
import type { Router } from '@orpc/server';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PortalContext } from '../../src/portal/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalProcedures } from '../../src/portal/procedures.ts';
import { portalImpl } from '../../src/portal/rpc.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';

const WAIT_MS = 100;

beforeEach(() => {
  setTenantWorkWaitMs(WAIT_MS);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  setTenantWorkWaitMs(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const tenants: string[] = [];
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
});

/**
 * A tenant with a portal and a signed-in portal user, then these limits laid over its plan's
 * (after the sign-in, so the sign-in runs under the defaults).
 */
async function portalWith(limits: Record<string, number>) {
  const tag = newId().slice(-10);
  const tenant = await createTestTenant();
  tenants.push(tenant.tenantId);
  const email = `visitor-${tag}@portal-busy.test`;
  await seedPortalUser({ tenantId: tenant.tenantId, email, name: 'Visitor' });
  const host = portalHostFor(tenant.subdomain);
  const session = await portalSignIn(email, host);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
       on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
      [tenant.tenantId, JSON.stringify(limits)],
    ),
  );
  return { tenantId: tenant.tenantId, host, session };
}

/** `count` transactions of the tenant that hold their places until `release()`. */
async function hold(tenantId: string, count = 1) {
  let release: () => void = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started: Promise<void>[] = [];
  const done: Promise<unknown>[] = [];
  for (let i = 0; i < count; i += 1) {
    let begun: () => void = () => {};
    started.push(
      new Promise<void>((resolve) => {
        begun = resolve;
      }),
    );
    done.push(
      getTenantDb(tenantId).read(async () => {
        begun();
        await until;
      }),
    );
  }
  await Promise.all(started);
  return {
    release: async () => {
      release();
      await Promise.all(done);
    },
  };
}

const busyBody = async (res: Response) =>
  ((await res.json()) as { json: { code: string; status: number; data: unknown } }).json;

describe('the cap on database work on the portal API', () => {
  it('a cap hit at the session read answers 429 TENANT_BUSY, not 500, and is not reported', async () => {
    const { tenantId, host, session } = await portalWith({
      'db.concurrent': 1,
      'limits.enforce': 1,
    });
    const report = vi.fn();
    const app = portalApp({ reportError: report });
    const client = app.as(session, host);
    // The first call reads the runtime and the settings, which the app then keeps.
    expect((await client.call('portal.me')).status).toBe(200);
    const held = await hold(tenantId);
    const res = await app.fetch(
      new Request(`https://${host}/api/rpc/portal/me`, {
        method: 'POST',
        headers: {
          origin: `https://${host}`,
          'content-type': 'application/json',
          cookie: session.cookie,
        },
        body: '{}',
      }),
    );
    await held.release();
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('1');
    expect(await busyBody(res)).toEqual({
      defined: true,
      code: 'TENANT_BUSY',
      status: 429,
      message: 'The workspace is busy',
      data: { retryAfterSeconds: 1 },
    });
    expect(report).not.toHaveBeenCalled();
    expect(tenantWorkInUse(tenantId)).toBe(0);
    // Once the place is free the same call is answered.
    expect((await client.call('portal.me')).status).toBe(200);
  });

  it('a cap hit inside a handler answers 429 TENANT_BUSY with Retry-After and is not reported', async () => {
    const { host, session } = await portalWith({});
    const report = vi.fn();
    const router = portalImpl.router({
      portal: {
        ...portalProcedures,
        me: portalImpl.portal.me.handler(async () => {
          throw new TenantBusyError(3);
        }),
      },
    });
    const app = portalApp({
      reportError: report,
      router: router as unknown as Router<never, PortalContext>,
    });
    const res = await app.fetch(
      new Request(`https://${host}/api/rpc/portal/me`, {
        method: 'POST',
        headers: {
          origin: `https://${host}`,
          'content-type': 'application/json',
          cookie: session.cookie,
        },
        body: '{}',
      }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('3');
    expect(await busyBody(res)).toMatchObject({
      code: 'TENANT_BUSY',
      status: 429,
      data: { retryAfterSeconds: 3 },
    });
    expect(report).not.toHaveBeenCalled();
  });

  it("the cap follows the billing state: a trial offer's db.concurrent and limits.enforce hold", async () => {
    // T06C merge review (T06B): the gate sets the cap from the limits of `portalRuntimeReader`,
    // which applies the billing state as the member API does (`allowanceIn`), so a trial's offer
    // limits are the cap's, not the plan's.
    const { tenantId, host, session } = await portalWith({});
    const offer = newId();
    await withConn('migrator', 'platform', async (c) => {
      const [plan] = (await c.query('select plan_key from platform.tenants where id = $1::uuid', [
        tenantId,
      ])) as { plan_key: string }[];
      await c.query(
        `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, limits,
           created_by)
         values ($1::uuid, 'campaign', $2, $3, 14, false, $4::jsonb, $5::uuid)`,
        [
          offer,
          `pb-${offer.slice(-12)}`,
          plan?.plan_key,
          JSON.stringify({ 'db.concurrent': 1, 'limits.enforce': 1 }),
          newId(),
        ],
      );
      await c.query(
        `insert into platform.tenant_billing (tenant_id, trial_ends_at, trial_offer_id, updated_at)
         values ($1::uuid, now() + interval '10 days', $2::uuid, now())
         on conflict (tenant_id) do update
           set trial_ends_at = now() + interval '10 days', trial_offer_id = $2::uuid,
               updated_at = now()`,
        [tenantId, offer],
      );
    });
    const app = portalApp();
    const client = app.as(session, host);
    expect((await client.call('portal.me')).status).toBe(200);
    const held = await hold(tenantId);
    const busy = await client.call('portal.me');
    await held.release();
    expect(busy.status).toBe(429);
    expect(busy.data).toMatchObject({ code: 'TENANT_BUSY', data: { retryAfterSeconds: 1 } });
    expect(tenantWorkInUse(tenantId)).toBe(0);
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `update platform.tenant_billing set trial_ends_at = null, trial_offer_id = null
          where tenant_id = $1::uuid`,
        [tenantId],
      );
      await c.query('delete from platform.trial_offers where id = $1::uuid', [offer]);
    });
  });

  it("the cap is the tenant's own: its limits.enforce 0 is kept although LIMITS_ENFORCE is 1", async () => {
    const { tenantId, host, session } = await portalWith({ 'limits.enforce': 0 });
    vi.stubEnv('LIMITS_ENFORCE', '1');
    const batches: UsageItem[][] = [];
    const app = portalApp({ usage: async (b) => void batches.push(b) });
    const client = app.as(session, host);
    expect((await client.call('portal.me')).status).toBe(200);
    // All four places of the default `db.concurrent` are taken: in observe the call still runs.
    const held = await hold(tenantId, 4);
    const busy = await client.call('portal.me');
    await held.release();
    expect(busy.status).toBe(200);
    // What the cap counted is the request's own `over.db.concurrent`, for its tenant only.
    const over = batches
      .flat()
      .filter((item) => item.metric === 'over.db.concurrent')
      .map((item) => [item.tenantId, item.value]);
    // Two transactions: the session read and the read of the published version.
    expect(over).toEqual([[tenantId, 2]]);
  });
});
