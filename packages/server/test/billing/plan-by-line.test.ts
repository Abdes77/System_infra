// The plan of a subscription is the one of our price line, although its Stripe price has no lookup key
// (TOF2S07; Q42.208; O5 of docs/design/part-43.md 10.2): at the first event, a repeated one and a late
// one, and after a change the customer makes. Who pays keeps price, plan and seats when another price
// comes into use. Real functions of the database, the app's own procedures, Stripe is the stand-in.
import type * as db from '@erp/db';
import { type PlanPrice, platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { onBillingEvent } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { type LinedPlan, linedPlan, retirePlans } from './price-lines.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  cardlessOffer,
  ensureStandardPlan,
  grantSelfService,
  planKeyOf,
  subscriptionsOf,
  type TestPlanOptions,
  trialTenant,
} from './support.ts';

// `platformApi()` with functions replaced by a test.
const over = vi.hoisted(() => ({ api: {} as Record<string, unknown> }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof db>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      Object.assign(real.platformApi(...args), over.api),
  };
});

let rig: BillingRig;
let offerId = '';
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  offerId = await cardlessOffer();
}, 60_000);
afterEach(() => {
  over.api = {};
  vi.restoreAllMocks();
});
afterAll(async () => {
  await retirePlans();
  vi.unstubAllEnvs();
  await rig?.close();
});

const plan = (options: TestPlanOptions = {}) => linedPlan(rig, 'bl', options);
/** A plan with a price in use. */
async function sold(amountMinor = 1000, options: TestPlanOptions = {}) {
  const p = await plan(options);
  return { p, line: await p.sell({ amountMinor }) };
}

type Answer = { status: number; data: unknown };
interface Preview {
  dueNow: { amount: number; currency: string };
  credit?: { amount: number };
  next: { amount: number };
  prorationDate: number;
  price?: { unitAmount: number; currency: string; interval: string; tax: string };
}
const ok = <T>({ status, data }: Answer): T => {
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};
const issuesOf = ({ status, data }: Answer) => {
  expect(status, JSON.stringify(data)).toBe(422);
  return (data as { data: { issues: unknown[] } }).data.issues;
};

const subscriptionAt = (id: string) =>
  rig.mock.state.subscriptions.get(id) as unknown as Stripe.Subscription;
/** What the company pays at Stripe: the price, the users. */
const paysAt = (id: string) => {
  const item = subscriptionAt(id).items.data[0];
  return { price: item?.price.id, seats: item?.quantity };
};
const noteOf = async (tenantId: string) =>
  (
    await sql(
      'select price_id::text as id from platform.tenant_billing where tenant_id = $1::uuid',
      [tenantId],
    )
  )[0]?.id;

/** A company on a trial of `key`, its billing user signed in. */
async function company(key: string) {
  const t = await trialTenant(rig, offerId, 5);
  await grantSelfService(t.tenantId);
  await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [t.tenantId, key]);
  const client = testApp().as(await signInAs(t.ownerEmail, t.host), t.host);
  const preview = async (planKey: string, seats: number) =>
    ok<Preview>(await client.call('billing.preview', { planKey, seats }));
  return {
    tenantId: t.tenantId,
    call: (procedure: string, input?: unknown) => client.call(procedure, input),
    preview,
    /** Changes with the figures of the preview, as a page that does not send the price back. */
    change: async (planKey: string, seats: number, said?: Preview) => {
      const { prorationDate, dueNow } = said ?? (await preview(planKey, seats));
      return client.call('billing.change', { planKey, seats, prorationDate, dueNow });
    },
    /** As the page does: with the price it was shown, too. */
    changeShown: async (planKey: string, seats: number, said: Preview) => {
      const { prorationDate, dueNow, price } = said;
      return client.call('billing.change', { planKey, seats, prorationDate, dueNow, price });
    },
    /** Buys on the payment page; the events are delivered, unless `held`. Answers the subscription. */
    buy: async (planKey: string, seats: number, held = false) => {
      const { url } = ok<{ url: string }>(
        await client.call('billing.checkout', { planKey, seats }),
      );
      const id = url.split('/').at(-1) as string;
      await (held ? rig.hold(() => rig.mock.pay(id)) : rig.mock.pay(id));
      return rig.mock.state.sessions.get(id)?.subscription as string;
    },
  };
}
/** Staff change the subscription at Stripe; its events are held back. Answers them, oldest first. */
async function atStripe(subscriptionId: string, line: PlanPrice, seats: number) {
  const item = subscriptionAt(subscriptionId).items.data[0]?.id as string;
  rig.held.length = 0;
  await rig.hold(() =>
    rig.stripe.subscriptions.update(subscriptionId, {
      items: [{ id: item, price: line.stripePriceId as string, quantity: seats }],
      proration_behavior: 'none',
    }),
  );
  return rig.held.map((payload) => JSON.parse(payload) as Stripe.Event);
}
const post = async (event: unknown) => (await rig.post(event)).status;

describe('the plan of a price without a lookup key (Q42.208)', () => {
  it('after the first event, after a change, each delivered twice, and with the older one last', async () => {
    const [from, to, next] = [await sold(500), await sold(1000), await sold(2000)];
    const c = await company(from.p.key);
    const id = await c.buy(to.p.key, 2, true);
    expect(subscriptionAt(id).items.data[0]?.price.lookup_key).toBeNull();
    // The subscription's own event comes before the one of the payment page, which says what was bought.
    const first = buildEvent('customer.subscription.updated', subscriptionAt(id));
    for (const _ of [1, 2]) expect(await post(first)).toBe(200);
    expect(await planKeyOf(c.tenantId)).toBe(to.p.key);

    const changed = (await atStripe(id, next.line, 3)).filter(
      (event) => event.type === 'customer.subscription.updated',
    );
    expect(changed).not.toHaveLength(0);
    for (const event of [...changed, ...changed, first]) expect(await post(event)).toBe(200);
    expect(await planKeyOf(c.tenantId)).toBe(next.p.key);
    expect(await subscriptionsOf(c.tenantId)).toMatchObject([{ status: 'active', seats: 3 }]);
  });

  it('O5: who pays keeps price, plan and seats when another price comes into use', async () => {
    const { p, line } = await sold(1000);
    const c = await company(p.key);
    const id = await c.buy(p.key, 2);
    const late = buildEvent('customer.subscription.updated', structuredClone(subscriptionAt(id)));
    await p.sell({ amountMinor: 1900 });
    const same = async (seats: number) => {
      expect(paysAt(id)).toEqual({ price: line.stripePriceId, seats });
      expect(await planKeyOf(c.tenantId)).toBe(p.key);
      expect(await subscriptionsOf(c.tenantId)).toMatchObject([{ status: 'active', seats }]);
      expect(await noteOf(c.tenantId)).toBe(line.id);
    };
    await same(2);
    const renewed = await fetch(`${rig.mock.url}/mock/subscriptions/${id}/invoice`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'paid' }),
    });
    expect(renewed.status).toBe(200);
    await same(2);
    expect((await c.preview(p.key, 3)).next.amount).toBe(3000);
    ok(await c.change(p.key, 3));
    await same(3);
    expect(await post(late)).toBe(200);
    await same(3);
  });

  it('a line and a lookup key that name different plans: the line wins', async () => {
    const [mine, other] = [await sold(1000), await plan()];
    const c = await company(mine.p.key);
    const id = await c.buy(mine.p.key, 1);
    const price = subscriptionAt(id).items.data[0]?.price as Stripe.Price;
    price.lookup_key = other.key;
    expect(await post(buildEvent('customer.subscription.updated', subscriptionAt(id)))).toBe(200);
    expect(await planKeyOf(c.tenantId)).toBe(mine.p.key);
    // And a change of seats stays at that price, and says the plan it is on.
    ok(await c.change(mine.p.key, 2));
    expect(paysAt(id)).toEqual({ price: mine.line.stripePriceId, seats: 2 });
    expect(await planKeyOf(c.tenantId)).toBe(mine.p.key);
  });

  it('a line of the other mode does not exist: the lookup key names the plan', async () => {
    const [keyed, lined] = [await plan({ unitAmount: 1000 }), await plan()];
    const c = await company(keyed.key);
    const id = await c.buy(keyed.key, 1);
    const live = await lined.draft({ amountMinor: 1000, livemode: true });
    const { price } = paysAt(id);
    await withConn('admin', 'platform', (conn) =>
      conn.query('select * from platform_api.plan_price_ready($1::uuid, $2::text)', [
        live.id,
        price,
      ]),
    );
    expect(await post(buildEvent('customer.subscription.updated', subscriptionAt(id)))).toBe(200);
    expect(await planKeyOf(c.tenantId)).toBe(keyed.key);
    expect(await noteOf(c.tenantId)).toBeNull();
  });

  it('our lines cannot be read: nothing is saved, the event comes again and is then right', async () => {
    const [from, to] = [await sold(500), await sold(1000)];
    const c = await company(from.p.key);
    const id = await c.buy(from.p.key, 1);
    const [event] = (await atStripe(id, to.line, 2)).filter(
      (e) => e.type === 'customer.subscription.updated',
    );
    const platform = {
      ...platformApi(),
      plan_price_by_stripe: () => Promise.reject(new Error('no database')),
    };
    const deps = { stripe: rig.stripe, platform };
    await expect(onBillingEvent(event as Stripe.Event, deps)).rejects.toThrow('no database');
    expect(await planKeyOf(c.tenantId)).toBe(from.p.key);
    expect(await subscriptionsOf(c.tenantId)).toMatchObject([{ seats: 1 }]);
    expect(await post(event)).toBe(200);
    expect(await planKeyOf(c.tenantId)).toBe(to.p.key);
    expect(await subscriptionsOf(c.tenantId)).toMatchObject([{ seats: 2 }]);
  });
});

describe('a change of plan', () => {
  it('to another plan and back costs the price in use each time, as the preview said', async () => {
    const [a, b] = [await sold(1000), await sold(2000)];
    const c = await company(a.p.key);
    const id = await c.buy(a.p.key, 1);
    const bNow = await b.p.sell({ amountMinor: 2500 });
    expect((await c.preview(b.p.key, 1)).next.amount).toBe(2500);
    ok(await c.change(b.p.key, 1));
    expect(paysAt(id)).toEqual({ price: bNow.stripePriceId, seats: 1 });
    expect(await planKeyOf(c.tenantId)).toBe(b.p.key);
    expect(await noteOf(c.tenantId)).toBe(bNow.id);
    // The price it had before is not kept for it.
    const aNow = await a.p.sell({ amountMinor: 1300 });
    // 25.00 was paid for this month: what is over is taken off the next invoice, which is of 13.00.
    const back = await c.preview(a.p.key, 1);
    expect(back.credit?.amount).toBe(1200);
    expect(back.next.amount).toBe(1300 - 1200);
    ok(await c.change(a.p.key, 1, back));
    expect(paysAt(id)).toEqual({ price: aNow.stripePriceId, seats: 1 });
    expect(await planKeyOf(c.tenantId)).toBe(a.p.key);
  });

  it('the price changes between the preview and the change: not charged, and told as another amount', async () => {
    const [a, b] = [await sold(1000), await sold(2000)];
    const c = await company(a.p.key);
    const id = await c.buy(a.p.key, 1);
    const said = await c.preview(b.p.key, 1);
    await b.p.sell({ amountMinor: 2500 });
    expect(issuesOf(await c.change(b.p.key, 1, said))).toMatchObject([
      { path: 'dueNow', code: 'amount_changed' },
    ]);
    expect(paysAt(id)).toEqual({ price: a.line.stripePriceId, seats: 1 });
    expect(await planKeyOf(c.tenantId)).toBe(a.p.key);
  });

  it('a cheaper plan whose price was put in use after the preview: nothing is due now at either price, and it is told as another amount all the same', async () => {
    const [a, b] = [await sold(3000), await sold(1000)];
    const c = await company(a.p.key);
    const id = await c.buy(a.p.key, 1);
    const said = await c.preview(b.p.key, 1);
    expect(said).toMatchObject({ dueNow: { amount: 0 }, credit: { amount: 2000 } });
    // The next second, so that "after the preview" can be told by the second the preview names.
    while (Math.floor(Date.now() / 1000) <= said.prorationDate) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const bNow = await b.p.sell({ amountMinor: 2000 });
    expect(issuesOf(await c.change(b.p.key, 1, said))).toMatchObject([
      { path: 'dueNow', code: 'amount_changed' },
    ]);
    expect(paysAt(id)).toEqual({ price: a.line.stripePriceId, seats: 1 });
    expect(await planKeyOf(c.tenantId)).toBe(a.p.key);
    // Shown again, it is the price of now: still nothing now, and less taken off what comes.
    const again = await c.preview(b.p.key, 1);
    expect(again).toMatchObject({ dueNow: { amount: 0 }, credit: { amount: 1000 } });
    ok(await c.change(b.p.key, 1, again));
    expect(paysAt(id)).toEqual({ price: bNow.stripePriceId, seats: 1 });
    expect(await planKeyOf(c.tenantId)).toBe(b.p.key);
  });

  it('the page sends back the price it was shown: no other one is ever charged, also in the same second and on a trial', async () => {
    const changed = [{ path: 'dueNow', code: 'amount_changed' }];
    const [a, b] = [await sold(3000), await sold(1000)];
    const c = await company(a.p.key);
    const id = await c.buy(a.p.key, 1);
    for (const status of ['active', 'trialing'] as const) {
      Object.assign(subscriptionAt(id), { status });
      const said = await c.preview(b.p.key, 1);
      expect(said.dueNow.amount).toBe(0);
      const was = said.price?.unitAmount as number;
      // At once, and without a word of the amount due now: neither the clock nor that amount tells it.
      const next = await b.p.sell({ amountMinor: was + 500 });
      const { prorationDate, price } = said;
      const asked = { planKey: b.p.key, seats: 1, prorationDate, price };
      expect(issuesOf(await c.call('billing.change', asked)), status).toMatchObject(changed);
      expect(paysAt(id)).toEqual({ price: a.line.stripePriceId, seats: 1 });
      expect((await c.preview(b.p.key, 1)).price).toEqual({
        unitAmount: next.amountMinor,
        currency: 'eur',
        interval: 'month',
        tax: 'exclusive',
      });
    }
    // Every part of it counts, and none of it is used.
    Object.assign(subscriptionAt(id), { status: 'active' });
    const now = await c.preview(b.p.key, 1);
    const shown = now.price as NonNullable<Preview['price']>;
    for (const wrong of [
      { unitAmount: 1 },
      { currency: 'usd' },
      { interval: 'year' },
      { tax: 'inclusive' },
    ]) {
      const res = await c.changeShown(b.p.key, 1, { ...now, price: { ...shown, ...wrong } });
      expect(issuesOf(res), JSON.stringify(wrong)).toMatchObject(changed);
    }
    while (Math.floor(Date.now() / 1000) <= now.prorationDate) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const agreed = await c.preview(b.p.key, 1);
    ok(await c.changeShown(b.p.key, 1, agreed));
    expect(await planKeyOf(c.tenantId)).toBe(b.p.key);
    // A change of seats says and keeps the price that is held.
    await b.p.sell({ amountMinor: 9000 });
    const seats = await c.preview(b.p.key, 2);
    expect(seats.price?.unitAmount).toBe(agreed.price?.unitAmount);
    ok(await c.changeShown(b.p.key, 2, seats));
  });

  it('to a price that is not what our line says, or to a plan whose price was stopped: no_price', async () => {
    const [a, b, gone] = [await sold(1000), await sold(2000), await sold(3000)];
    const c = await company(a.p.key);
    const id = await c.buy(a.p.key, 1);
    Object.assign(rig.mock.state.prices.get(b.line.stripePriceId as string) as object, {
      unit_amount: 1,
    });
    await gone.p.stop(gone.line);
    for (const key of [b.p.key, gone.p.key]) {
      const res = await c.call('billing.preview', { planKey: key, seats: 1 });
      expect(issuesOf(res)).toMatchObject([{ path: 'planKey', code: 'no_price' }]);
    }
    expect(paysAt(id)).toEqual({ price: a.line.stripePriceId, seats: 1 });
  });

  it('a server that stops between Stripe and the save: the next event puts it right', async () => {
    const [a, b] = [await sold(1000), await sold(2000)];
    const c = await company(a.p.key);
    const id = await c.buy(a.p.key, 1);
    const said = await c.preview(b.p.key, 1);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    over.api = { billing_subscription_save: () => Promise.reject(new Error('the server stopped')) };
    rig.held.length = 0;
    const res = await rig.hold(() => c.change(b.p.key, 1, said));
    expect(res.status).toBe(500);
    over.api = {};
    expect(paysAt(id)).toEqual({ price: b.line.stripePriceId, seats: 1 });
    expect(await planKeyOf(c.tenantId)).toBe(a.p.key);
    const events = rig.held.map((payload) => JSON.parse(payload) as Stripe.Event);
    const event = events.find((e) => e.type === 'customer.subscription.updated');
    expect(await post(event)).toBe(200);
    expect(await planKeyOf(c.tenantId)).toBe(b.p.key);
    expect(await noteOf(c.tenantId)).toBe(b.line.id);
  });
});

describe('a plan that staff retired', () => {
  const retire = (p: LinedPlan) =>
    sql(`update platform.plans set status = 'retired', public = false where key = $1`, [p.key]);

  it('held through a line: the company changes its seats at its price, and nobody else gets the plan', async () => {
    const [mine, theirs] = [await sold(1000), await sold(1500)];
    const c = await company(mine.p.key);
    const other = await company(theirs.p.key);
    const id = await c.buy(mine.p.key, 1);
    await other.buy(theirs.p.key, 1);
    await retire(mine.p);
    ok(await c.change(mine.p.key, 3));
    expect(paysAt(id)).toEqual({ price: mine.line.stripePriceId, seats: 3 });
    expect(await planKeyOf(c.tenantId)).toBe(mine.p.key);
    const refused = await other.call('billing.preview', { planKey: mine.p.key, seats: 1 });
    expect(issuesOf(refused)).toMatchObject([{ path: 'planKey', code: 'plan_not_available' }]);
  });

  it('that the platform names while the company pays for another one is not open to it', async () => {
    const [retired, paid] = [await sold(1000), await sold(1500)];
    const c = await company(paid.p.key);
    await c.buy(paid.p.key, 1);
    await retire(retired.p);
    await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
      c.tenantId,
      retired.p.key,
    ]);
    const res = await c.call('billing.preview', { planKey: retired.p.key, seats: 2 });
    expect(issuesOf(res)).toMatchObject([{ path: 'planKey', code: 'plan_not_available' }]);
  });
});

describe('the note for staff', () => {
  it('is right after a purchase, a change and an event; an older event leaves it', async () => {
    const [a, b, d] = [await sold(1000), await sold(2000), await sold(3000)];
    const c = await company(a.p.key);
    const id = await c.buy(a.p.key, 1);
    expect(await noteOf(c.tenantId)).toBe(a.line.id);
    const old = buildEvent('customer.subscription.updated', structuredClone(subscriptionAt(id)));
    ok(await c.change(b.p.key, 1));
    expect(await noteOf(c.tenantId)).toBe(b.line.id);
    for (const event of await atStripe(id, d.line, 1)) expect(await post(event)).toBe(200);
    expect(await noteOf(c.tenantId)).toBe(d.line.id);
    expect(await post(old)).toBe(200);
    expect(await noteOf(c.tenantId)).toBe(d.line.id);
    // Its end leaves what it paid.
    await rig.stripe.subscriptions.cancel(id);
    expect(await noteOf(c.tenantId)).toBe(d.line.id);
  });

  it('the end of an older subscription, told once more, leaves the note of the one that runs', async () => {
    const [a, b] = [await sold(1000), await sold(2000)];
    const c = await company(a.p.key);
    const before = await c.buy(a.p.key, 1);
    await rig.stripe.subscriptions.cancel(before);
    await c.buy(b.p.key, 1);
    expect(await noteOf(c.tenantId)).toBe(b.line.id);
    const end = buildEvent('customer.subscription.deleted', subscriptionAt(before));
    expect(await post(end)).toBe(200);
    expect(await noteOf(c.tenantId)).toBe(b.line.id);
    expect(await planKeyOf(c.tenantId)).toBe(b.p.key);
  });

  it('cannot be written: it is logged, and the event does all else', async () => {
    const [a, b] = [await sold(1000), await sold(2000)];
    const c = await company(a.p.key);
    const id = await c.buy(a.p.key, 1);
    const [event] = (await atStripe(id, b.line, 4)).filter(
      (e) => e.type === 'customer.subscription.updated',
    );
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    over.api = { tenant_price_note: () => Promise.reject(new Error('no database')) };
    expect(await post(event)).toBe(200);
    expect(JSON.stringify(logged.mock.calls)).toContain('was not noted');
    expect(await planKeyOf(c.tenantId)).toBe(b.p.key);
    expect(await subscriptionsOf(c.tenantId)).toMatchObject([{ status: 'active', seats: 4 }]);
    expect(await noteOf(c.tenantId)).toBe(a.line.id);
  });
});
