// Deleting a tenant settles its advertising money first (TADYS13b; autobuild/SPEC.md Q41.522):
// `tenants.delete` answers `CONFLICT` with the reason until the money is settled, and has cancelled
// and removed nothing then. The deletion stands and goes on by itself, so each request is on record
// (`packages/server-admin/test/lifecycle/advertising.test.ts` has the runner). What settling does is proven by the engine's own tests
// (`packages/server/test/advertising/funds/deletion.test.ts`). The process runs as the role of the
// hosted staff app, and Stripe is the stand-in.
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createStripeClient, type StripeClient } from '@erp/server';
import { createLocalObjectStore } from '@erp/server/adapters';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type StripeMock, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import { deleteTenant } from '../../src/procedures/delete.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { closeTenant, eurTenant, fund, staffLog, stoppedTenant } from '../advertising/support.ts';
import { sql } from '../plans/support.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
useOwnDatabase();
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

type Rig = StripeMock & { pay(sessionId: string): Promise<unknown> };

const DAY_MS = 86_400_000;
const TABLES = ['ads_funds', 'ads_funding', 'ads_charges', 'ads_refunds'];
const app = staffApp();
const objectsDir = mkdtempSync(join(tmpdir(), 'erp-delete-advertising-'));
const store = createLocalObjectStore(objectsDir);
let mock: Rig;
let stripe: StripeClient;
let owner: StaffTestSession;

beforeAll(async () => {
  mock = (await startStripeMock({ port: 0 })) as Rig;
  stripe = createStripeClient({ mockUrl: mock.url });
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', mock.url);
  vi.stubEnv('APP_ENV', 'test');
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', objectsDir);
  setDbRole('admin');
});
beforeEach(async () => {
  owner = await signInStaff('owner');
});
afterAll(async () => {
  setDbRole('client');
  vi.unstubAllEnvs();
  await mock.close();
});

const control = async (path: string, body: unknown = {}): Promise<void> => {
  const res = await fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`stand-in: ${path} answered ${res.status}`);
};

/** An active subscription at the stand-in, on the tenant's row; its id. */
async function subscribe(tenantId: string): Promise<string> {
  const [price] = (await stripe.prices.list({ lookup_keys: ['standard'] })).data;
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: String(price?.id), quantity: 1 }],
    customer_email: `${newId()}@example.test`,
    success_url: 'https://app.erp.test/done',
    cancel_url: 'https://app.erp.test/no',
  });
  await mock.pay(session.id);
  const { subscription } = await stripe.checkout.sessions.retrieve(session.id);
  await sql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_customer_id, stripe_subscription_id, status, seats)
     values ($1, 'standard', $2, $3, $4, 'active', 1)`,
    [newId(), tenantId, `cus_${newId()}`, String(subscription)],
  );
  return String(subscription);
}

/** A closed tenant that paid for advertising and stopped so long ago, with a subscription and a file. */
async function paidTenant(stoppedDays: number) {
  const tenant = await stoppedTenant(stripe, mock.url, { stoppedDays });
  const { tenantId, invoiceId } = tenant;
  const subscription = await subscribe(tenantId);
  await store.write({
    tenantId,
    fileId: newId(),
    contentType: 'application/octet-stream',
    bytes: new Uint8Array([1]),
  });
  await closeTenant(tenantId);
  const [row] = await sql<{ subdomain: string }>(
    'select subdomain from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  const { customer } = await stripe.invoices.retrieve(invoiceId);
  return {
    ...tenant,
    subscription,
    customer: String(customer),
    subdomain: String(row?.subdomain),
  };
}
type Paid = Awaited<ReturnType<typeof paidTenant>>;

const del = ({ tenantId, subdomain }: Paid) =>
  app.call('tenants.delete', { tenantId, confirmSubdomain: subdomain }, owner.cookie);

/** The rows of the four tables, and what else a deletion ends or removes. */
async function stateOf({ tenantId, subscription }: Pick<Paid, 'tenantId' | 'subscription'>) {
  const rows = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const counts: Record<string, number> = {};
    for (const table of TABLES) {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from tenant.${table} where tenant_id = $1::uuid`,
        [tenantId],
      );
      counts[table] = row?.n ?? -1;
    }
    await c.query('commit');
    return counts;
  });
  const [platform] = await sql<{ tenants: number; organizations: number; subscriptions: number }>(
    `select (select count(*)::int from platform.tenants where id = $1::uuid) as tenants,
        (select count(*)::int from auth.organization where id = $1::uuid) as organizations,
        (select count(*)::int from auth.subscription where reference_id = $1::uuid) as subscriptions`,
    [tenantId],
  );
  return {
    ...rows,
    ...platform,
    hasObjects: existsSync(join(objectsDir, 't', tenantId)),
    subscription: (await stripe.subscriptions.retrieve(subscription)).status,
  };
}
const THERE = {
  ads_funds: 1,
  ads_funding: 1,
  ads_charges: 1,
  ads_refunds: 0,
  tenants: 1,
  organizations: 1,
  subscriptions: 1,
  hasObjects: true,
  subscription: 'active',
};
const GONE = {
  ads_funds: 0,
  ads_funding: 0,
  ads_charges: 0,
  ads_refunds: 0,
  tenants: 0,
  organizations: 0,
  subscriptions: 0,
  hasObjects: false,
};

async function expectRefused(tenant: Paid, reason: string): Promise<void> {
  const res = await del(tenant);
  expect(res.status, JSON.stringify(res.data)).toBe(409);
  expect(res.data).toMatchObject({ code: 'CONFLICT', data: { reason } });
}

describe('tenants.delete: advertising', () => {
  it('refused with each reason and everything in place; settled, the tenant is gone', async () => {
    const [tenant, other] = await Promise.all([paidTenant(6), paidTenant(6)]);
    const { db, customer, invoiceId } = tenant;
    await expectRefused(tenant, 'advertising_not_settled');
    expect(await stateOf(tenant)).toEqual(THERE);

    await fund(db, { stoppedAt: new Date(Date.now() - 8 * DAY_MS) });
    await control(`/mock/customers/${customer}/next-refund`, { pending: 'insufficient_funds' });
    for (const _ of [1, 2]) {
      await expectRefused(tenant, 'advertising_refund_open');
      expect(await stateOf(tenant)).toEqual({ ...THERE, ads_funds: 2, ads_refunds: 1 });
    }
    // Three were asked for, and one deletion stands.
    const asked = { action: 'tenants.delete' };
    expect(await staffLog(owner.staffId)).toMatchObject([asked, asked, asked]);
    const open = await sql<{ state: string; waits: string }>(
      `select state, progress->>'waitingFor' as waits from platform.tenant_operations
        where tenant_id = $1::uuid and kind = 'delete'`,
      [tenant.tenantId],
    );
    expect(open).toEqual([{ state: 'queued', waits: 'advertising' }]);

    const { data: notes } = await stripe.creditNotes.list({ invoice: invoiceId });
    expect(notes).toHaveLength(1);
    const refund = notes[0]?.refunds[0]?.refund;
    await control(`/mock/refunds/${typeof refund === 'string' ? refund : refund?.id}/succeed`);
    const res = await del(tenant);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await stateOf(tenant)).toEqual({ ...GONE, subscription: 'canceled' });
    expect((await stripe.creditNotes.list({ invoice: invoiceId })).data).toHaveLength(1);
    expect(await staffLog(owner.staffId)).toMatchObject([
      asked,
      asked,
      asked,
      // The deletion itself, by the runner.
      { action: 'lifecycle.delete' },
      asked,
    ]);
    // The other tenant's money and subscription are as they were.
    expect(await stateOf(other)).toEqual(THERE);
  });

  it('Stripe does not answer: refused, nothing cancelled or removed; then deleted', async () => {
    const tenant = await paidTenant(8);
    vi.stubEnv('STRIPE_MOCK_URL', 'http://127.0.0.1:1');
    try {
      await expectRefused(tenant, 'advertising_not_settled');
    } finally {
      vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    }
    expect(await stateOf(tenant)).toEqual(THERE);
    // An id in capitals is the same tenant; what is kept at Stripe has it as everywhere else.
    expect((await del({ ...tenant, tenantId: tenant.tenantId.toUpperCase() })).status).toBe(200);
    expect(await stateOf(tenant)).toEqual({ ...GONE, subscription: 'canceled' });
    const { data: notes } = await stripe.creditNotes.list({ invoice: tenant.invoiceId });
    expect(notes).toMatchObject([{ metadata: { tenantId: tenant.tenantId } }]);
  });

  it('cancelSubscriptions false: nothing is asked and nothing is paid back', async () => {
    const tenant = await paidTenant(8);
    vi.stubEnv('STRIPE_MOCK_URL', 'http://127.0.0.1:1');
    try {
      await deleteTenant(tenant.tenantId, undefined, { cancelSubscriptions: false });
    } finally {
      vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    }
    expect(await stateOf(tenant)).toEqual({ ...GONE, subscription: 'active' });
    expect((await stripe.creditNotes.list({ invoice: tenant.invoiceId })).data).toEqual([]);
  });

  it('a tenant with a fee and no money is deleted without a call to Stripe', async () => {
    const { tenantId } = await eurTenant();
    await closeTenant(tenantId);
    vi.stubEnv('STRIPE_MOCK_URL', 'http://127.0.0.1:1');
    try {
      await deleteTenant(tenantId);
    } finally {
      vi.stubEnv('STRIPE_MOCK_URL', mock.url);
    }
    expect(await sql('select 1 from platform.tenants where id = $1::uuid', [tenantId])).toEqual([]);
  });
});
