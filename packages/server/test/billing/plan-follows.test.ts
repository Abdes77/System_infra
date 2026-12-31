// The tenant's plan follows its Stripe subscription whichever side changed it (T06BS08a; design
// part 6, 2.16; KPI KB1): after `billing.change`, and separately after a
// `customer.subscription.updated` the stand-in sends for a change made at Stripe, the tenant's
// `platform.tenants.plan_key` is the plan whose key is the price's lookup key, and `me.get` shows
// that plan's features on the next request of the same app (its cached tenant state is dropped).
// A lookup key no plan has leaves the plan as it is. The plugin's plan list is `plans_public`,
// kept five minutes. The time across processes (a 30 s cache) is plan-follows.slow.test.ts.

import type { PlatformApi, PublicPlan } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createStripeClient,
  createTenantCheckout,
  PLAN_LIST_TTL_MS,
  pluginPlans,
} from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  cardlessOffer,
  ensureStandardPlan,
  grantSelfService,
  type PaidTenant,
  paidTenant,
  planKeyOf,
  testPlan,
  trialTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
let paid: PaidTenant;
let owner = { cookie: '' };
let plus = '';
let other = '';
/** One app for the whole file: its tenant-state cache is what must be dropped. */
const app = testApp();

const featuresNow = async (): Promise<string[]> => {
  const res = await app.as(owner, paid.host).call('me.get');
  expect(res.status).toBe(200);
  return (res.data as { features: string[] }).features;
};

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  // A second plan with a price at the stand-in and other features than `standard`'s test plan.
  plus = await testPlan(rig, 'pfplus', {
    unitAmount: 2500,
    features: ['core', 'builder', 'calendar.view'],
  });
  other = await testPlan(rig, 'pfother', {
    unitAmount: 2000,
    features: ['core', 'builder', 'records.history'],
  });
  paid = await paidTenant(rig, 2);
  await grantSelfService(paid.tenantId);
  owner = await signInAs(paid.ownerEmail, paid.host);
}, 60_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

describe('the plan follows the subscription', () => {
  it('after billing.change: plan_key and the features of me.get on the next request', async () => {
    // The app has the tenant's state cached (30 s) before the change.
    const before = await featuresNow();
    expect(before).not.toContain('calendar.view');
    expect(await planKeyOf(paid.tenantId)).toBe('standard');
    const changed = Date.now();
    const res = await app.as(owner, paid.host).call('billing.change', {
      planKey: plus,
      seats: 2,
      prorationDate: Math.floor(Date.now() / 1000),
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await planKeyOf(paid.tenantId)).toBe(plus);
    const after = await featuresNow();
    const ms = Date.now() - changed;
    expect(after).toContain('calendar.view');
    expect(after).toContain('billing.self_service');
    console.log(`KB1 billing.change -> features (same process): ${ms} ms`);
  });

  it('after a customer.subscription.updated sent by the stand-in for a change made at Stripe', async () => {
    expect(await featuresNow()).not.toContain('records.history');
    const sub = await rig.stripe.subscriptions.retrieve(paid.subscriptionId);
    const price = (await rig.stripe.prices.list({ lookup_keys: [other], limit: 1 })).data[0];
    const changed = Date.now();
    // The portal or the Stripe dashboard: the stand-in sends the event to the app.
    await rig.stripe.subscriptions.update(paid.subscriptionId, {
      items: [{ id: sub.items.data[0]?.id as string, price: price?.id as string, quantity: 2 }],
      proration_behavior: 'create_prorations',
    });
    expect(await planKeyOf(paid.tenantId)).toBe(other);
    const after = await featuresNow();
    const ms = Date.now() - changed;
    expect(after).toContain('records.history');
    expect(after).not.toContain('calendar.view');
    console.log(`KB1 customer.subscription.updated -> features (same process): ${ms} ms`);
  });

  it('a lookup key no plan has leaves the plan as it is', async () => {
    const res = await fetch(`${rig.mock.url}/mock/prices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lookup_key: 'pf-no-such-plan', unit_amount: 500 }),
    });
    const price = (await res.json()) as { id: string };
    const sub = await rig.stripe.subscriptions.retrieve(paid.subscriptionId);
    await rig.stripe.subscriptions.update(paid.subscriptionId, {
      items: [{ id: sub.items.data[0]?.id as string, price: price.id, quantity: 2 }],
      proration_behavior: 'none',
    });
    expect(await planKeyOf(paid.tenantId)).toBe(other);
    expect(await featuresNow()).toContain('records.history');
  });
});

describe('a plan gets a new price at Stripe, which takes the lookup key', () => {
  /** The new price of the plan; the one before stays, without the key. */
  async function newPrice(key: string, unitAmount: number): Promise<void> {
    const prices = [...rig.mock.state.prices.values()] as unknown as Stripe.Price[];
    const before = prices.find((price) => price.lookup_key === key);
    if (!before) throw new Error(`no price of ${key}`);
    before.lookup_key = null;
    // A subscription shows the price as it is now, at Stripe; the stand-in keeps a copy of it.
    for (const sub of [
      ...rig.mock.state.subscriptions.values(),
    ] as unknown as Stripe.Subscription[]) {
      for (const { price } of sub.items.data) if (price.id === before.id) price.lookup_key = null;
    }
    const res = await fetch(`${rig.mock.url}/mock/prices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lookup_key: key, unit_amount: unitAmount }),
    });
    expect(res.status).toBe(200);
  }
  /** A payment page of `billing.checkout` for a workspace on a card-less trial of `standard`. */
  async function page(planKey: string, stripe: Stripe) {
    const t = await trialTenant(rig, await cardlessOffer(), 5);
    const input = {
      planKey,
      seats: 1,
      successUrl: 'https://x.test/',
      cancelUrl: 'https://x.test/',
    };
    const { id } = await createTenantCheckout(
      { ...input, tenantId: t.tenantId, email: t.ownerEmail, seatsInUse: async () => 1 },
      { stripe },
    );
    return { tenantId: t.tenantId, id };
  }
  const pay = async (id: string): Promise<string> => {
    await rig.mock.pay(id);
    return rig.mock.state.sessions.get(id)?.subscription as string;
  };

  it('while the payment page is open: the workspace gets the plan it paid for', async () => {
    const key = await testPlan(rig, 'pfopen', { unitAmount: 1000 });
    const { tenantId, id } = await page(key, rig.stripe);
    await newPrice(key, 1500);
    const sub = await pay(id);
    expect(await planKeyOf(tenantId)).toBe(key);

    // Later the plan is changed at Stripe, and that price loses its key too: the page says nothing of it.
    const next = await testPlan(rig, 'pfnext', { unitAmount: 1200 });
    const price = (await rig.stripe.prices.list({ lookup_keys: [next], limit: 1 })).data[0];
    const item = (await rig.stripe.subscriptions.retrieve(sub)).items.data[0];
    await rig.stripe.subscriptions.update(sub, {
      items: [{ id: item?.id as string, price: price?.id as string, quantity: 1 }],
    });
    expect(await planKeyOf(tenantId)).toBe(next);
    await newPrice(next, 1300);
    const session = await rig.stripe.checkout.sessions.retrieve(id);
    const again = buildEvent('checkout.session.completed', session);
    expect((await rig.post(again)).status).toBe(200);
    expect(await planKeyOf(tenantId)).toBe(next);
  });

  it('before the payment page is made: it sells the new price at once', async () => {
    const key = await testPlan(rig, 'pffresh', { unitAmount: 1000 });
    const stripe = createStripeClient({ mockUrl: rig.mock.url });
    await page(key, stripe);
    await newPrice(key, 1500);
    const { tenantId, id } = await page(key, stripe);
    expect((await stripe.checkout.sessions.retrieve(id)).amount_subtotal).toBe(1500);
    await pay(id);
    expect(await planKeyOf(tenantId)).toBe(key);
  });

  it('while a change of plan is made: the workspace gets the plan it changed to', async () => {
    const key = await testPlan(rig, 'pfchange', { unitAmount: 3000 });
    // The list of plans remembers the price for five minutes.
    expect((await app.as(owner, paid.host).call('billing.plans')).status).toBe(200);
    await newPrice(key, 3500);
    const res = await app.as(owner, paid.host).call('billing.change', {
      planKey: key,
      seats: 2,
      prorationDate: Math.floor(Date.now() / 1000),
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await planKeyOf(paid.tenantId)).toBe(key);
  });
});

describe("the plugin's plan list", () => {
  const plan = (key: string): PublicPlan => ({
    key,
    name: key,
    description: {},
    seatMin: 1,
    seatMax: null,
    sort: 0,
    features: [],
    limits: {},
  });

  it('is the public plans, matched by lookup key, read at most once per five minutes', async () => {
    let calls = 0;
    let list = [plan('standard'), plan('plus')];
    const platform = {
      plans_public: async () => {
        calls += 1;
        return list;
      },
    } as unknown as PlatformApi;
    let now = 1_000_000;
    const plans = pluginPlans({ platform }, PLAN_LIST_TTL_MS, () => now);
    expect(await plans()).toEqual([
      { name: 'standard', lookupKey: 'standard' },
      { name: 'plus', lookupKey: 'plus' },
    ]);
    list = [plan('standard')];
    now += PLAN_LIST_TTL_MS - 1;
    expect(await plans()).toHaveLength(2);
    expect(calls).toBe(1);
    now += 1;
    expect(await plans()).toEqual([{ name: 'standard', lookupKey: 'standard' }]);
    expect(calls).toBe(2);
    expect(PLAN_LIST_TTL_MS).toBe(5 * 60_000);
  });

  it('reads the plans of the database by default', async () => {
    const keys = (await pluginPlans()()).map((p) => p.name);
    expect(keys).toContain(plus);
    expect(keys).toContain(other);
  });
});
