// Deleting a tenant cancels its subscriptions first (T06BS10, design part-06 4.3 and item 12.8,
// requirement Q6.45), against the Stripe stand-in of tools/stripe-mock: an active subscription is
// `canceled` at the stand-in and the tenant is gone; an already cancelled one and an unknown id
// let the deletion go on; a row already `canceled` is not sent; a Stripe that answers 500 stops
// the deletion (`CONFLICT` `stripe_cancel_failed`) with every row and object of the tenant in
// place, and a second run after it deletes. The tenant's `billing_notices` and `meter_reports` go,
// its `trial_uses` stay. Without an ops store the deletion ends `no_store` before Stripe is asked.
// The deletion runs as an operation of the lifecycle tick (T11FS05): a call answers
// `{ deleted, operationId }`, and one that did not finish in the request is run to its end here;
// one that no request runs (an automatic one) is done by the tick alone.
import { existsSync, mkdtempSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { createLocalObjectStore } from '@erp/server/adapters';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { createOperation, getOperation } from '../../src/lifecycle/operations.ts';
import { runLifecycleTick, runOperationInline } from '../../src/lifecycle/tick.ts';
import { deleteTenant } from '../../src/procedures/delete.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
useOwnDatabase();
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

// Undone after the last case, so the file can share its worker with other files.
afterAll(() => {
  vi.unstubAllEnvs();
});

const unique = (prefix: string): string =>
  `${prefix}${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
const app = staffApp();
const objectsDir = mkdtempSync(join(tmpdir(), 'erp-delete-cancels-'));
const store = createLocalObjectStore(objectsDir);

/** The parts of the stand-in this file uses beyond those `../credits/tools.d.ts` declares. */
type Rig = StripeMock & {
  pay(sessionId: string): Promise<unknown>;
  cancel(subscriptionId: string): Promise<unknown>;
  state: StripeMock['state'] & { events: { type: string }[] };
};

let mock: Rig;
let stripe: StripeClient;
let failing: Server;
let failingUrl: string;
let owner: StaffTestSession;
let offerId: string;

/** A Stripe that answers every request with 500 `api_error`. */
async function startFailingStripe(): Promise<Server> {
  const server = createServer((_req, res) => {
    res.writeHead(500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { type: 'api_error', message: 'stand-in failure' } }));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return server;
}

beforeAll(async () => {
  mock = (await startStripeMock({ port: 0 })) as Rig;
  stripe = createStripeClient({ mockUrl: mock.url });
  failing = await startFailingStripe();
  failingUrl = `http://127.0.0.1:${(failing.address() as AddressInfo).port}`;
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_DIR', objectsDir);
  // The retained audit log of a deleted tenant (T11FS05) goes to a folder of this file.
  vi.stubEnv('OPS_S3_BUCKET', '');
  vi.stubEnv('OPS_DIR', mkdtempSync(join(tmpdir(), 'erp-delete-cancels-ops-')));
  owner = await signInStaff('owner');
  offerId = newId();
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, status, created_by)
       values ($1, 'campaign', $2, 'standard', 14, false, 'ended', $3)`,
      [offerId, unique('dc-'), newId()],
    );
  });
});

afterAll(async () => {
  await mock?.close();
  await new Promise((done) => failing?.close(done));
});

/** A paid subscription at the stand-in: its id. */
async function stripeSubscription(): Promise<string> {
  const [price] = (await stripe.prices.list({ lookup_keys: ['standard'] })).data;
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: price?.id as string, quantity: 2 }],
    customer_email: `${unique('pay')}@example.test`,
    success_url: 'https://app.erp.test/done',
    cancel_url: 'https://app.erp.test/no',
  });
  await mock.pay(session.id);
  return (await stripe.checkout.sessions.retrieve(session.id)).subscription as string;
}

const statusAt = async (id: string): Promise<string> =>
  (await stripe.subscriptions.retrieve(id)).status;

interface Closed {
  tenantId: string;
  subdomain: string;
  fileId: string;
}

/**
 * A closed tenant with the `auth.subscription` rows of `subs` (Stripe id and stored status), one
 * stored file (row and object), one billing notice and one trial use.
 */
async function closedTenant(subs: { id: string; status: string }[]): Promise<Closed> {
  const subdomain = unique('dc');
  const { tenantId } = await seedTenant({
    subdomain,
    plan: 'standard',
    users: [`${unique('o')}@example.test`],
  });
  const fileId = newId();
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `insert into tenant.file_objects (tenant_id, id, kind, name, content_type, size, status)
       values ($1, $2, 'attachment', 'f.bin', 'application/octet-stream', 4, 'clean')`,
      [tenantId, fileId],
    );
    await c.query('commit');
  });
  await store.write({
    tenantId,
    fileId,
    contentType: 'application/octet-stream',
    bytes: new Uint8Array([1, 2, 3, 4]),
  });
  await withConn('migrator', 'platform', async (c) => {
    for (const sub of subs) {
      await c.query(
        `insert into auth.subscription
           (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status, seats)
         values ($1, 'standard', $2, $3, $4, $5, 2)`,
        [newId(), tenantId, `cus_${unique('dc')}`, sub.id, sub.status],
      );
    }
    await c.query(
      `insert into platform.billing_notices (tenant_id, key, kind) values ($1, 'trial_ending:1', 'trial_ending')`,
      [tenantId],
    );
    await c.query(
      `insert into platform.meter_reports (tenant_id, metric, month, allowance, plan_key, owed)
       values ($1, 'ai_tokens', '2026-12-01', 100, 'standard', 5)`,
      [tenantId],
    );
    await c.query(
      `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id)
       values ($1, $2, $3, false, $4)`,
      [newId(), offerId, unique('hash'), tenantId],
    );
    await c.query(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [tenantId],
    );
  });
  return { tenantId, subdomain, fileId };
}

const platformCount = async (sql: string, tenantId: string): Promise<number> =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query<{ n: number }>(`select count(*)::int as n from ${sql}`, [tenantId]),
    )
  )[0]?.n ?? -1;

const fileRows = async (tenantId: string): Promise<number> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const [row] = await c.query<{ n: number }>(
      'select count(*)::int as n from tenant.file_objects where tenant_id = $1::uuid',
      [tenantId],
    );
    await c.query('commit');
    return row?.n ?? -1;
  });

/** What is left of the tenant, table by table, and whether its objects are still stored. */
async function leftOf(t: Closed): Promise<Record<string, number | boolean>> {
  return {
    tenants: await platformCount('platform.tenants where id = $1::uuid', t.tenantId),
    organization: await platformCount('auth.organization where id = $1::uuid', t.tenantId),
    members: await platformCount('auth.member where organization_id = $1::uuid', t.tenantId),
    subscriptions: await platformCount(
      'auth.subscription where reference_id = $1::uuid',
      t.tenantId,
    ),
    billingNotices: await platformCount(
      'platform.billing_notices where tenant_id = $1::uuid',
      t.tenantId,
    ),
    meterReports: await platformCount(
      'platform.meter_reports where tenant_id = $1::uuid',
      t.tenantId,
    ),
    trialUses: await platformCount('platform.trial_uses where tenant_id = $1::uuid', t.tenantId),
    fileRows: await fileRows(t.tenantId),
    objects: existsSync(join(objectsDir, 't', t.tenantId)),
  };
}

/**
 * Asks for the deletion and, when it did not finish in the request (T11FS05: it runs in the
 * background), runs its operation to the end as the tick would.
 */
async function del(t: Closed) {
  const res = await app.call(
    'tenants.delete',
    { tenantId: t.tenantId, confirmSubdomain: t.subdomain },
    owner.cookie,
  );
  if (res.status !== 200) return res;
  expect(res.data).toEqual({ deleted: expect.any(Boolean), operationId: expect.any(String) });
  const { deleted, operationId } = res.data as { deleted: boolean; operationId: string };
  let state = deleted ? 'done' : null;
  for (let i = 0; i < 20 && state !== 'done'; i++) {
    state = await runOperationInline(operationId, 20_000);
  }
  expect(state).toBe('done');
  return res;
}

const deletedEvents = (since: number) =>
  mock.state.events.slice(since).filter((e) => e.type === 'customer.subscription.deleted');

describe('deleting a tenant cancels its subscriptions', () => {
  it('cancels an active subscription, goes on past an already cancelled and an unknown one, and skips a canceled row', async () => {
    const active = await stripeSubscription();
    const cancelledThere = await stripeSubscription();
    await mock.cancel(cancelledThere);
    // Stored as `canceled`: not sent to Stripe, so the stand-in keeps it active.
    const storedCanceled = await stripeSubscription();
    const unknown = `sub_${unique('unknown')}`;
    const t = await closedTenant([
      { id: active, status: 'active' },
      { id: cancelledThere, status: 'active' },
      { id: unknown, status: 'past_due' },
      { id: storedCanceled, status: 'canceled' },
    ]);
    const since = mock.state.events.length;

    const res = await del(t);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await statusAt(active)).toBe('canceled');
    expect(await statusAt(cancelledThere)).toBe('canceled');
    expect(await statusAt(storedCanceled)).toBe('active');
    expect(deletedEvents(since)).toHaveLength(1);
    expect(await leftOf(t)).toEqual({
      tenants: 0,
      organization: 0,
      members: 0,
      subscriptions: 0,
      billingNotices: 0,
      meterReports: 0,
      trialUses: 1,
      fileRows: 0,
      objects: false,
    });
  });

  it('the lifecycle tick alone cancels and deletes, the meter rows included, with the runner of production', async () => {
    const active = await stripeSubscription();
    const t = await closedTenant([{ id: active, status: 'active' }]);
    expect((await leftOf(t)).meterReports).toBe(1);
    const { id } = await createOperation(t.tenantId, 'delete', {
      requestedBy: owner.staffId,
      notBefore: new Date(),
    });
    const prefix = unique('dc-tick-');
    let state: string | undefined;
    for (let i = 0; i < 20 && state !== 'done'; i++) {
      await runLifecycleTick({
        budgetMs: 20_000,
        seams: { cursorPrefix: prefix, tenantIds: [t.tenantId], hourly: {}, perTick: [] },
      });
      state = (await getOperation(id))?.state;
    }
    expect(state).toBe('done');
    expect(await statusAt(active)).toBe('canceled');
    expect(await leftOf(t)).toEqual({
      tenants: 0,
      organization: 0,
      members: 0,
      subscriptions: 0,
      billingNotices: 0,
      meterReports: 0,
      trialUses: 1,
      fileRows: 0,
      objects: false,
    });
  });

  it('stops before anything is deleted when Stripe fails, and a second run deletes', async () => {
    const active = await stripeSubscription();
    const t = await closedTenant([{ id: active, status: 'active' }]);
    const before = await leftOf(t);
    expect(before).toEqual({
      tenants: 1,
      organization: 1,
      members: 1,
      subscriptions: 1,
      billingNotices: 1,
      meterReports: 1,
      trialUses: 1,
      fileRows: 1,
      objects: true,
    });

    vi.stubEnv('STRIPE_MOCK_URL', failingUrl);
    try {
      const refused = await del(t);
      expect(refused.status).toBe(409);
      expect(refused.data).toMatchObject({
        code: 'CONFLICT',
        data: { reason: 'stripe_cancel_failed', fields: [active] },
      });
    } finally {
      vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    }
    expect(await leftOf(t)).toEqual(before);
    expect(await statusAt(active)).toBe('active');
    expect(
      await platformCount(
        `platform.staff_audit where action = 'tenants.delete' and target = 'tenant:' || $1`,
        t.tenantId,
      ),
    ).toBe(0);

    // Safe to repeat: with Stripe back, the same call cancels and deletes.
    const res = await del(t);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await statusAt(active)).toBe('canceled');
    expect((await leftOf(t)).tenants).toBe(0);
    expect((await leftOf(t)).objects).toBe(false);
  });

  it('cancels nothing and removes nothing without an ops store, and a second run deletes', async () => {
    const active = await stripeSubscription();
    const t = await closedTenant([{ id: active, status: 'active' }]);
    const before = await leftOf(t);
    const since = mock.state.events.length;
    // Production without OPS_S3_BUCKET has no ops store; APP_ENV stays `test`, so the Stripe
    // stand-in is still the one asked, and it would take a cancel.
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const refused = await del(t);
      expect(refused.status, JSON.stringify(refused.data)).toBe(409);
      expect(refused.data).toMatchObject({ code: 'CONFLICT', data: { reason: 'no_store' } });
    } finally {
      vi.stubEnv('NODE_ENV', 'test');
    }
    expect(await statusAt(active)).toBe('active');
    expect(deletedEvents(since)).toEqual([]);
    expect(await leftOf(t)).toEqual(before);

    const res = await del(t);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await statusAt(active)).toBe('canceled');
    expect((await leftOf(t)).tenants).toBe(0);
  });

  it('throws from deleteTenant when Stripe cannot be reached, naming the subscription', async () => {
    const active = await stripeSubscription();
    const t = await closedTenant([{ id: active, status: 'trialing' }]);
    vi.stubEnv('STRIPE_MOCK_URL', 'http://127.0.0.1:1');
    try {
      await expect(deleteTenant(t.tenantId)).rejects.toMatchObject({
        name: 'TenantDeleteError',
        subscriptionId: active,
      });
    } finally {
      vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    }
    expect((await leftOf(t)).tenants).toBe(1);
    expect((await leftOf(t)).objects).toBe(true);
    await deleteTenant(t.tenantId);
    expect(await statusAt(active)).toBe('canceled');
    expect((await leftOf(t)).tenants).toBe(0);
  });

  it('leaves no meter row of an active tenant billed beyond its allowance, whose rows are noted as they go', async () => {
    const t = await closedTenant([{ id: await stripeSubscription(), status: 'trialing' }]);
    await withConn('migrator', 'platform', async (c) => {
      await c.query(
        `update platform.tenants set status = 'active', closed_at = null where id = $1::uuid`,
        [t.tenantId],
      );
      await c.query('delete from platform.meter_reports where tenant_id = $1::uuid', [t.tenantId]);
      await c.query(
        `insert into platform.tenant_overrides as o (tenant_id, limits)
         values ($1::uuid, '{"ai.overage": 1, "ai.tokens_month": 100}')
         on conflict (tenant_id) do update set limits = excluded.limits`,
        [t.tenantId],
      );
    });
    // Only the local tools delete a tenant that is not closed; the triggers of 0670 note it.
    await deleteTenant(t.tenantId, undefined, { cancelSubscriptions: false });
    expect(await leftOf(t)).toMatchObject({ tenants: 0, subscriptions: 0, meterReports: 0 });
  });

  it('cancels nothing for a local test tenant deleted with cancelSubscriptions false', async () => {
    const active = await stripeSubscription();
    const t = await closedTenant([{ id: active, status: 'active' }]);
    await deleteTenant(t.tenantId, undefined, { cancelSubscriptions: false });
    expect(await statusAt(active)).toBe('active');
    expect((await leftOf(t)).tenants).toBe(0);
  });
});
