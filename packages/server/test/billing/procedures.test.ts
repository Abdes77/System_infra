// `billing.status` and `billing.portal` (step S064), and the member limit taken from the
// subscription's seats.
import { platformApi } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { createCheckout, limitsWithSeats } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { rowOf } from './ended-support.ts';
import { type BillingRig, billingRig, DOMAIN, ensureStandardPlan, startSignup } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
let tenantId = '';
let host = '';
let sub = '';
let owner = { cookie: '' };
let member = { cookie: '' };
const app = () => testApp();

beforeAll(async () => {
  rig = await billingRig();
  // The shared client of the process (used by `billing.portal`) talks to this stand-in.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  const signup = await startSignup(2);
  const checkout = await createCheckout(
    {
      signupId: signup.id,
      seats: 2,
      successUrl: 'https://app.erp.test/done',
      cancelUrl: 'https://app.erp.test/cancel',
    },
    { stripe: rig.stripe },
  );
  await fetch(`${rig.mock.url}/checkout/${checkout.id}/pay`, {
    method: 'POST',
    redirect: 'manual',
  });
  tenantId = (await platformApi().signup_get(signup.id))?.tenantId as string;
  sub = rig.mock.state.sessions.get(checkout.id)?.subscription as string;
  host = `${signup.subdomain}.${DOMAIN}`;
  const other = `${unique('member')}@example.test`;
  await addOrganizationMember(tenantId, await findOrCreateUser(other));
  owner = await signInAs(signup.email, host);
  member = await signInAs(other, host);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

describe('billing.status', () => {
  it('shows the plan, the seats in use and the limit from the subscription', async () => {
    // Staff's name when `standard` is public in this database (the platform seed makes it so), else
    // its key; plan-names.test.ts proves both with plans of its own.
    const listed = (await platformApi().plans_public()).find((p) => p.key === 'standard');
    const res = await app().as(owner, host).call('billing.status');
    expect(res.status).toBe(200);
    const { period_end: end } = await rowOf(sub);
    const paidUntil = (end as Date).getTime();
    expect(res.data).toEqual({
      // What a cancellation would come to (TUI26S03).
      cancelEndsAt: new Date(paidUntil).toISOString(),
      keptUntil: new Date(paidUntil + 90 * 86_400_000).toISOString(),
      keepDays: 90,
      plan: { key: 'standard', name: listed?.name ?? 'standard' },
      seats: { used: 2, limit: 2 },
      pastDueSince: null,
      lockAt: null,
      locked: false,
      stage: 'ok',
      readOnlyAt: null,
      shutAt: null,
      state: 'active',
      trialEndsAt: null,
      billingUser: true,
      portal: true,
      subscribed: true,
    });
  });

  it('tells a member who is not the billing user so', async () => {
    const res = await app().as(member, host).call('billing.status');
    expect(res.status).toBe(200);
    expect((res.data as { billingUser: boolean }).billingUser).toBe(false);
    expect(res.data).not.toHaveProperty('portal');
    expect(res.data).not.toHaveProperty('subscribed');
  });

  it('shows the non-payment clock and answers while the workspace is read-only or shut', async () => {
    // Day 20: read-only since day 14, shut from day 30; `lockAt` is the shut date.
    const since = new Date(Date.now() - 20 * 86_400_000);
    await platformApi('migrator').billing_set_past_due(tenantId, since);
    try {
      const res = await app().as(owner, host).call('billing.status');
      expect(res.status).toBe(200);
      const shutAt = new Date(since.getTime() + 30 * 86_400_000).toISOString();
      expect(res.data).toMatchObject({
        pastDueSince: since.toISOString(),
        lockAt: shutAt,
        locked: false,
        stage: 'restricted',
        readOnlyAt: new Date(since.getTime() + 14 * 86_400_000).toISOString(),
        shutAt,
      });
      // Day 40: shut, and billing.status still answers.
      const longAgo = new Date(Date.now() - 40 * 86_400_000);
      await platformApi('migrator').billing_set_past_due(tenantId, null);
      await platformApi('migrator').billing_set_past_due(tenantId, longAgo);
      const shut = await app().as(owner, host).call('billing.status');
      expect(shut.status).toBe(200);
      expect(shut.data).toMatchObject({ locked: true, stage: 'shut' });
    } finally {
      await platformApi('migrator').billing_set_past_due(tenantId, null);
    }
  });
});

describe('billing.portal', () => {
  it('gives the billing user a portal session of the tenant customer', async () => {
    const res = await app().as(owner, host).call('billing.portal');
    expect(res.status).toBe(200);
    const { url } = res.data as { url: string };
    expect(url.startsWith(`${rig.mock.publicUrl}/portal/`)).toBe(true);
    const portal = rig.mock.state.portals.get(url.split('/').at(-1) as string);
    expect(portal?.customer).toBe(rig.mock.state.subscriptions.get(sub)?.customer);
    expect(portal?.return_url).toBe(`https://${host}/`);
  });

  it('is refused to anyone else', async () => {
    const res = await app().as(member, host).call('billing.portal');
    expect(res.status).toBe(403);
  });
});

describe('the member limit', () => {
  it('is the subscription quantity: a third member does not fit two seats, then fits three', async () => {
    const third = await findOrCreateUser(`${unique('third')}@example.test`);
    await expect(addOrganizationMember(tenantId, third)).rejects.toBeDefined();
    expect(await memberCount()).toBe(2);
    await rig.mock.setQuantity(sub, 3);
    await addOrganizationMember(tenantId, third);
    expect(await memberCount()).toBe(3);
    const res = await testApp().as(owner, host).call('billing.status');
    expect((res.data as { seats: unknown }).seats).toEqual({ used: 3, limit: 3 });
  });
});

async function memberCount(): Promise<number> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query('select 1 from auth.member where organization_id = $1::uuid', [tenantId]),
  );
  return rows.length;
}

describe('limitsWithSeats', () => {
  it('takes the quantity, capped by a seat limit of the plan', () => {
    expect(limitsWithSeats({ records: 10 }, null)).toEqual({ records: 10 });
    expect(limitsWithSeats({ records: 10 }, 4)).toEqual({ records: 10, seats: 4 });
    expect(limitsWithSeats({ seats: 3 }, 4)).toEqual({ seats: 3 });
    expect(limitsWithSeats({ seats: 10 }, 4)).toEqual({ seats: 4 });
  });
});
