// Non-payment (step S067, stages of T01AS05): the alert for the billing contact only, the grace
// period, the read-only stage from day 14 and the shut from day 30 with the payment page still
// reachable, and a paid invoice restoring access at once. The tests set `past_due_since` directly;
// no clock-changing route exists in the server.
import { platformApi } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { createCheckout } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { type BillingRig, billingRig, DOMAIN, ensureStandardPlan, startSignup } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY = 86_400_000;

let rig: BillingRig;
let tenantId = '';
let host = '';
let sub = '';
let contact = { cookie: '' };
let payerEmail = '';
let member = { cookie: '' };

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  const signup = await startSignup(3);
  const checkout = await createCheckout(
    {
      signupId: signup.id,
      seats: 3,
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
  payerEmail = signup.email;
  contact = await signInAs(signup.email, host);
  member = await signInAs(other, host);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

/** Puts the tenant's overdue payment `days` days back, or clears it; and drops the overrides. */
async function pastDue(days: number | null): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('delete from platform.tenant_overrides where tenant_id = $1::uuid', [tenantId]);
    await c.query(
      'update platform.tenant_billing set past_due_since = $2 where tenant_id = $1::uuid',
      [tenantId, days === null ? null : new Date(Date.now() - days * DAY)],
    );
  });
}

async function override(graceDays: number, graceUntil: Date | null = null): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, grace_days, grace_until)
       values ($1::uuid, $2, $3)
       on conflict (tenant_id) do update set grace_days = $2, grace_until = $3`,
      [tenantId, graceDays, graceUntil],
    ),
  );
}

type Me = {
  locked: boolean;
  stage: string;
  readOnlyAt: string | null;
  shutAt: string | null;
  billingAlert: { pastDueSince: string; lockAt: string | null; daysLeft: number } | null;
};
const meOf = async (who: { cookie: string }, app = testApp()) => {
  const res = await app.as(who, host).call('me.get');
  expect(res.status).toBe(200);
  return res.data as Me;
};

beforeEach(async () => {
  await pastDue(null);
});

describe('the alert', () => {
  it('is absent while paid up', async () => {
    expect(await meOf(contact)).toMatchObject({ locked: false, billingAlert: null });
  });

  it('on day 0 only the billing contact has it, with the days left', async () => {
    await pastDue(0);
    const mine = await meOf(contact);
    expect(mine.locked).toBe(false);
    expect(mine.billingAlert).toMatchObject({ daysLeft: 14 });
    const other = await meOf(member);
    expect(other).toMatchObject({ locked: false, billingAlert: null });
  });

  it('counts the days down and shows the lock date', async () => {
    await pastDue(10);
    const mine = await meOf(contact);
    expect(mine.billingAlert?.daysLeft).toBe(4);
    const since = Date.parse(mine.billingAlert?.pastDueSince as string);
    expect(Date.parse(mine.billingAlert?.lockAt as string)).toBe(since + 14 * DAY);
  });

  it('a failed payment from Stripe starts it for the contact alone', async () => {
    await rig.mock.renew(sub, 'failed');
    expect((await meOf(contact)).billingAlert).not.toBeNull();
    expect((await meOf(member)).billingAlert).toBeNull();
  });
});

/** A change every member may try: refused by the stage before the record store is reached. */
const change = (who: { cookie: string }, app = testApp()) =>
  app.as(who, host).call('records.create', { typeId: 'none', values: {} });

describe('the grace period, the read-only stage and the shut', () => {
  it('day 13: past due, nothing refused', async () => {
    await pastDue(13);
    expect(await meOf(contact)).toMatchObject({ locked: false, stage: 'past_due' });
    expect(await meOf(member)).toMatchObject({ locked: false, stage: 'past_due' });
    expect((await testApp().as(member, host).call('config.resolved')).status).toBe(200);
    expect((await change(member)).status).not.toBe(402);
  });

  it('day 15: read-only for everyone: reads answer, a change is 402 TENANT_READ_ONLY', async () => {
    await pastDue(15);
    const mine = await meOf(contact);
    expect(mine).toMatchObject({ locked: false, stage: 'restricted' });
    expect(mine.billingAlert?.daysLeft).toBe(0);
    expect(Date.parse(mine.shutAt as string) - Date.parse(mine.readOnlyAt as string)).toBe(
      16 * DAY,
    );
    expect(await meOf(member)).toMatchObject({
      locked: false,
      stage: 'restricted',
      billingAlert: null,
    });
    expect((await testApp().as(member, host).call('config.resolved')).status).toBe(200);
    const res = await change(member);
    expect(res.status).toBe(402);
    expect(res.data).toMatchObject({ code: 'TENANT_READ_ONLY' });
  });

  it('day 30: shut for everyone, and the answer is 402 TENANT_LOCKED', async () => {
    await pastDue(30);
    const mine = await meOf(contact);
    expect(mine).toMatchObject({ locked: true, stage: 'shut' });
    expect(mine.billingAlert?.daysLeft).toBe(0);
    expect(await meOf(member)).toMatchObject({ locked: true, stage: 'shut', billingAlert: null });
    const res = await testApp().as(member, host).call('config.resolved');
    expect(res.status).toBe(402);
    expect(res.data).toMatchObject({ code: 'TENANT_LOCKED' });
  });

  it('a grace_days override of the tenant moves the read-only date', async () => {
    await pastDue(15);
    await override(30);
    expect((await meOf(contact)).stage).toBe('past_due');
    await override(10);
    expect(await meOf(contact)).toMatchObject({ stage: 'restricted', locked: false });
  });

  it('a grace_until override of the tenant moves the read-only date, the shut date and the date shown', async () => {
    await pastDue(15);
    const until = new Date(Date.now() + 3 * DAY);
    await override(14, until);
    const open = await meOf(contact);
    expect(open).toMatchObject({ locked: false, stage: 'past_due' });
    expect(open.billingAlert?.daysLeft).toBe(3);
    expect(Date.parse(open.shutAt as string)).toBe(until.getTime() + 16 * DAY);
    await override(14, new Date(Date.now() - DAY));
    expect((await meOf(contact)).stage).toBe('restricted');
  });

  it('shut tenants still reach billing.status, billing.portal and me.get', async () => {
    await pastDue(31);
    const app = testApp();
    const status = await app.as(contact, host).call('billing.status');
    expect(status.status).toBe(200);
    expect(status.data).toMatchObject({ locked: true, billingUser: true });
    const other = await app.as(member, host).call('billing.status');
    expect(other.status).toBe(200);
    expect(other.data).toMatchObject({ locked: true, billingUser: false });
    // Members who are not the contact learn whom to ask; the contact is not told about itself.
    expect((other.data as { payer: { email: string } }).payer.email).toBe(payerEmail);
    expect(status.data).not.toHaveProperty('payer');
    expect((await app.as(contact, host).call('billing.portal')).status).toBe(200);
    expect((await app.as(member, host).call('billing.portal')).status).toBe(403);
    expect((await app.as(member, host).call('me.get')).status).toBe(200);
  });
});

describe('payment restores access', () => {
  it('invoice.paid clears the clock and unlocks at once, in the same running app', async () => {
    const app = rig.app;
    await rig.mock.renew(sub, 'failed');
    // Move the clock back so that the workspace is shut, then let the app see it.
    await withConn('migrator', 'platform', (c) =>
      c.query('update platform.tenant_billing set past_due_since = $2 where tenant_id = $1::uuid', [
        tenantId,
        new Date(Date.now() - 31 * DAY),
      ]),
    );
    // A second failed invoice changes nothing about the running clock but drops cached state.
    const second = await rig.mock.renew(sub, 'failed');
    expect((await meOf(contact, app)).locked).toBe(true);
    expect((await app.as(member, host).call('config.resolved')).status).toBe(402);

    // The customer pays every invoice that failed, the newest first. At Stripe a paid renewal
    // would pay its own invoice only: the older ones stay open, and while one is, the workspace
    // stays shut.
    await rig.mock.payInvoice(second.id);
    expect((await meOf(contact, app)).locked).toBe(true);
    const open = await rig.stripe.invoices.list({ subscription: sub, status: 'open', limit: 100 });
    expect(open.data.length).toBeGreaterThan(0);
    for (const invoice of open.data) await rig.mock.payInvoice(invoice.id as string);
    // No waiting for the 30 s cache of the tenant state.
    expect(await meOf(contact, app)).toMatchObject({ locked: false, billingAlert: null });
    expect((await app.as(member, host).call('config.resolved')).status).toBe(200);
    const status = await app.as(contact, host).call('billing.status');
    expect(status.data).toMatchObject({ pastDueSince: null, lockAt: null, locked: false });
  });
});
