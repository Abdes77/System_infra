// Events about a subscription that was over before its company went on with an offer after its plan (migration 6190,
// TOF3S09): what stood then stands. An event about that subscription, late or told again, starts no clock of
// non-payment by itself; a payment that fails does, as for any company; and whoever took no offer, or pays for a plan
// again, is judged as before. Through the webhook, with the stand-in of Stripe.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createCheckout } from '../../src/billing/index.ts';
import { signInAs } from '../../src/testing.ts';
import { platformSql } from './advance-support.ts';
import { atStripe, clockOf, daysPass, endOf, stateOf } from './ended-support.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  DOMAIN,
  ensureStandardPlan,
  startSignup,
  testPlan,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

let rig: BillingRig;
let plan = '';
const OFFER = newId();

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  plan = await testPlan(rig, 'leftbehind', { unitAmount: 1000 });
  await platformSql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, limits, created_by)
     values ($1::uuid, 'campaign', $2, $3, null, false, '{"seats": 5}', $1::uuid)`,
    [OFFER, `left-${OFFER.slice(-12)}`, plan],
  );
  await platformSql('update platform.plans set next_family = $2::uuid where key = $1', [
    plan,
    OFFER,
  ]);
}, 60_000);
afterAll(async () => {
  await platformSql('update platform.plans set next_family = null where key = $1', [plan]);
  vi.unstubAllEnvs();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 30_000);

async function done(event: { id: string }): Promise<void> {
  const res = await rig.post(event);
  expect([res.status, await res.json()]).toEqual([200, { received: true, processed: true }]);
}

interface Company {
  tenantId: string;
  sub: string;
  invoice: string;
  email: string;
  host: string;
}
/**
 * A company whose last invoice was never paid and whose end we knew before any event of it: shut for some weeks, and
 * no clock runs. Stripe's own events about both are still to come. `unpaid`: Stripe gave that subscription up and has
 * not ended it; another one of the company, which was cancelled, is over.
 */
async function endedQuietly(how: 'canceled' | 'unpaid' = 'canceled'): Promise<Company> {
  const signup = await startSignup(2);
  const checkout = await createCheckout(
    { signupId: signup.id, seats: 2, successUrl: 'https://a.test/', cancelUrl: 'https://a.test/' },
    { stripe: rig.stripe },
  );
  const session = await rig.mock.pay(checkout.id);
  const tenantId = (await platformApi().signup_get(signup.id))?.tenantId as string;
  const sub = session.subscription as string;
  const invoice = (await rig.hold(() => rig.mock.renew(sub, 'failed'))).id as string;
  if (how === 'canceled') await rig.hold(() => rig.mock.cancel(sub));
  else {
    atStripe(rig, sub).status = 'unpaid';
    // (At Stripe too: an event about one of them has the server read them all.)
    const before = `sub_before_${newId()}`;
    rig.mock.state.subscriptions.set(before, {
      ...structuredClone(atStripe(rig, sub)),
      id: before,
      status: 'canceled',
      latest_invoice: null,
    });
    await platformSql(
      `insert into auth.subscription
         (id, plan, reference_id, stripe_subscription_id, status, period_end, cancel_at_period_end, ended_at)
       values ($1::uuid, $2, $3::uuid, $4, 'canceled', now(), true, now())`,
      [newId(), plan, tenantId, before],
    );
  }
  const [item] = atStripe(rig, sub).items.data;
  await platformSql(
    `update auth.subscription
        set status = $2, cancel_at_period_end = $2 = 'canceled',
            period_end = to_timestamp($3::float8), ended_at = case when $2 = 'canceled' then now() end
      where stripe_subscription_id = $1`,
    [sub, how, item?.current_period_end],
  );
  await platformSql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
    tenantId,
    plan,
  ]);
  // Here and at Stripe: longer ago than any period that was begun.
  await daysPass(rig, tenantId, [sub], 80);
  expect(await clockOf(tenantId)).toBeNull();
  expect((await stateOf(tenantId)).state).toBe('shut');
  return { tenantId, sub, invoice, email: signup.email, host: `${signup.subdomain}.${DOMAIN}` };
}
const take = async ({ tenantId }: Company) => {
  expect(await platformApi().tenant_take_offer(tenantId, OFFER)).toMatchObject({ taken: true });
};
/** The end of the old one, told under a new event id each time. */
const toldAgain = ({ sub }: Company) =>
  done(buildEvent('customer.subscription.deleted', atStripe(rig, sub)));
const failed = ({ invoice }: Company) =>
  done(buildEvent('invoice.payment_failed', rig.mock.state.invoices.get(invoice)));

describe('a company on an offer after its plan', () => {
  it('the end of the old subscription told again, twice: no clock, and open 15 and 40 days later', async () => {
    const made = await endedQuietly();
    await take(made);
    for (let n = 0; n < 2; n += 1) {
      await toldAgain(made);
      expect(await clockOf(made.tenantId)).toBeNull();
    }
    for (const days of [15, 25]) {
      await daysPass(rig, made.tenantId, [made.sub], days);
      expect(await stateOf(made.tenantId)).toMatchObject({ state: 'active', stage: 'ok' });
      expect(await endOf(made.tenantId)).toMatchObject({ goneAt: null, deleteAt: null });
    }
  });

  it('one that was left unpaid is ended by Stripe months later: no clock, and open 40 days after that', async () => {
    const made = await endedQuietly('unpaid');
    await take(made);
    await daysPass(rig, made.tenantId, [made.sub], 100);
    await rig.hold(() => rig.mock.cancel(made.sub));
    await toldAgain(made);
    const [row] = await platformSql(
      'select status from auth.subscription where stripe_subscription_id = $1',
      [made.sub],
    );
    expect(row?.status).toBe('canceled');
    expect(await clockOf(made.tenantId)).toBeNull();
    await daysPass(rig, made.tenantId, [made.sub], 40);
    expect(await stateOf(made.tenantId)).toMatchObject({
      state: 'active',
      stage: 'ok',
      trialLimits: { seats: 5 },
    });
    expect(await endOf(made.tenantId)).toMatchObject({ goneAt: null, deleteAt: null });
  });

  it('a payment that fails starts the clock, and the end told again does not take it away', async () => {
    const made = await endedQuietly();
    await take(made);
    await failed(made);
    const since = await clockOf(made.tenantId);
    expect(since).not.toBeNull();
    expect((await stateOf(made.tenantId)).state).toBe('past_due');
    await toldAgain(made);
    expect(await clockOf(made.tenantId)).toEqual(since);
    expect((await stateOf(made.tenantId)).state).toBe('past_due');
    // Paid, it stops, and the company is open on its offer.
    await rig.mock.payInvoice(made.invoice);
    expect(await clockOf(made.tenantId)).toBeNull();
    expect(await stateOf(made.tenantId)).toMatchObject({
      state: 'active',
      trialLimits: { seats: 5 },
    });
  });
});

describe('everybody else, as before', () => {
  it.each([
    ['its end, told again', 'canceled'],
    ['the end of one that was left unpaid', 'unpaid'],
  ] as const)(
    'who took no offer: %s starts no clock, and the company stays shut',
    async (_name, how) => {
      const made = await endedQuietly(how);
      expect(await platformApi().subscription_left_behind(made.tenantId, made.sub)).toBe(false);
      if (how === 'unpaid') await rig.hold(() => rig.mock.cancel(made.sub));
      await toldAgain(made);
      expect(await clockOf(made.tenantId)).toBeNull();
      expect((await stateOf(made.tenantId)).state).toBe('shut');
    },
  );

  it('who pays for a plan again: no clock from the old one, and a clock of its own from the new one', async () => {
    const made = await endedQuietly();
    await take(made);
    const client = rig.app.as(await signInAs(made.email, made.host), made.host);
    const checkout = await client.call('billing.checkout', { planKey: plan, seats: 2 });
    expect(checkout.status, JSON.stringify(checkout.data)).toBe(200);
    const id = (checkout.data as { url: string }).url.split('/').at(-1) as string;
    const { subscription } = await rig.mock.pay(id);
    expect(await platformApi().subscription_left_behind(made.tenantId, made.sub)).toBe(false);
    await toldAgain(made);
    expect(await clockOf(made.tenantId)).toBeNull();
    await rig.mock.renew(subscription as string, 'failed');
    expect(await clockOf(made.tenantId)).not.toBeNull();
  });

  it('a subscription is asked about by its own company only, and only while the offer is on', async () => {
    const [one, two] = [await endedQuietly(), await endedQuietly()];
    await take(one);
    const api = platformApi();
    expect(await api.subscription_left_behind(one.tenantId, one.sub)).toBe(true);
    expect(await api.subscription_left_behind(one.tenantId, two.sub)).toBe(false);
    expect(await api.subscription_left_behind(two.tenantId, one.sub)).toBe(false);
  });
});
