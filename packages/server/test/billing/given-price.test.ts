// Another price of its plan that staff gave one company (TOF3S06, Q42.304; migration 4245), as the company
// meets it: what `billing.status` and `billing.plans` say, what the payment page asks and what is then
// billed. Every amount here is compared with the one that is charged. The row is written as staff's
// procedure writes it, with the staff's role. Stripe is the stand-in.
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { type OfferOfTest, offer, putOnOffer, staffSay } from '../offers/next-support.ts';
import { unique } from '../request-path/support.ts';
import { linedPlan, retirePlans } from './price-lines.ts';
import {
  type BillingRig,
  billingRig,
  DOMAIN,
  ensureStandardPlan,
  grantSelfService,
  provisionForTest,
} from './support.ts';

const DAY = 86_400_000;
const REASON = 'A promise nobody else hears of';
const STAFF = newId();
let rig: BillingRig;
beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
}, 60_000);
afterAll(async () => {
  await retirePlans();
  vi.unstubAllEnvs();
  await rig?.close();
});

const plan = () => linedPlan(rig, 'gp');
interface Price {
  unitAmount: number;
}
interface Status {
  subscribed?: boolean;
  toPay?: Price & { seats: number; total: number };
}
interface Listed {
  key: string;
  price: Price | null;
  held?: true;
}
type Answer = { status: number; data: unknown };
/** The answer; nothing the company is told says that staff gave it a price, why, or who did. */
const ok = <T>({ status, data }: Answer): T => {
  const text = JSON.stringify(data);
  expect(status, text).toBe(200);
  expect(text).not.toContain(REASON);
  expect(text).not.toContain(STAFF);
  return data as T;
};

/** The company of a signup for the plan that never paid, at this price. */
async function company(planKey: string, line: PlanPrice) {
  const api = platformApi();
  const email = `${unique('owner')}@example.test`;
  const userId = await findOrCreateUser(email);
  const signup = await api.signup_create({
    id: newId(),
    email,
    userId,
    companyName: `Company ${unique('c')}`,
    subdomain: unique('s'),
    planKey,
    seats: 1,
  });
  expect(await api.signup_set_price(signup.id, line.id)).toBe(true);
  await api.signup_mark_paid(signup.id);
  const tenantId = await provisionForTest(signup.id, rig.auth);
  await grantSelfService(tenantId);
  const host = `${signup.subdomain}.${DOMAIN}`;
  const owner = testApp().as(await signInAs(email, host), host);
  const call = (procedure: string, input?: unknown) => owner.call(procedure, input);
  /** Presses "Pay": the payment page. */
  const page = async (key = planKey, seats = 1) => {
    const { url } = ok<{ url: string }>(await call('billing.checkout', { planKey: key, seats }));
    return url.split('/').at(-1) as string;
  };
  return {
    tenantId,
    userId,
    call,
    page,
    status: async () => ok<Status>(await call('billing.status')),
    listed: async (key = planKey) =>
      ok<{ plans: Listed[] }>(await call('billing.plans')).plans.find((p) => p.key === key),
    /** Pays the page; answers the subscription. */
    pay: async (session: string) => {
      await rig.mock.pay(session);
      return rig.mock.state.sessions.get(session)?.subscription as string;
    },
  };
}
type Company = Awaited<ReturnType<typeof company>>;

/** Gives the company this line, as `tenants.price.give` writes it. */
async function give(c: Company, line: PlanPrice, subscription: string | null = null) {
  const id = newId();
  await withConn('admin', 'platform', (conn) =>
    conn.query(
      `insert into platform.tenant_prices
         (id, tenant_id, price_id, stripe_subscription_id, reason, given_by)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6::uuid)`,
      [id, c.tenantId, line.id, subscription, REASON, STAFF],
    ),
  );
  return id;
}
async function rowOf(id: string) {
  const [row] = await withConn('migrator', 'platform', (conn) =>
    conn.query<{
      subscription: string | null;
      applied: boolean;
      why: string | null;
      not_before: Date | null;
    }>(
      `select stripe_subscription_id as subscription, applied_at is not null as applied,
              ended_why as why, not_before
         from platform.tenant_prices where id = $1::uuid`,
      [id],
    ),
  );
  return row as NonNullable<typeof row>;
}
/** What a payment page asks for, in all. */
function asked(session: string): number {
  const at = rig.mock.state.sessions.get(session) as unknown as {
    _line_items: { price: string; quantity: number }[];
  };
  const [item] = at._line_items;
  const price = rig.mock.state.prices.get(item?.price as string);
  return (price?.unit_amount as number) * (item?.quantity as number);
}
const itemOf = (id: string) => {
  const sub = rig.mock.state.subscriptions.get(id) as unknown as Stripe.Subscription;
  const item = sub.items.data[0];
  return [item?.price.unit_amount, item?.quantity];
};
/** What the next bill of the subscription comes to. */
async function nextBill(id: string): Promise<number> {
  const invoice = (await rig.mock.renew(id, 'paid')) as unknown as Stripe.Invoice;
  return invoice.amount_paid;
}

describe('a company without a subscription', () => {
  it('is shown the price given and pays it, from the first bill on', async () => {
    const p = await plan();
    const line = await p.sell({ amountMinor: 900 });
    const c = await company(p.key, line);
    const low = await p.ready({ amountMinor: 700 });
    expect((await c.status()).toPay).toMatchObject({ unitAmount: 900 });
    const id = await give(c, low);
    expect((await c.status()).toPay).toMatchObject({ unitAmount: 700, total: 700 });
    expect(await c.listed()).toMatchObject({ price: { unitAmount: 700 }, held: true });
    const session = await c.page();
    expect(asked(session)).toBe(700);
    const subscription = await c.pay(session);
    expect(itemOf(subscription)).toEqual([700, 1]);
    // It is that subscription's from now on; that it is applied says the sweep, once it read it (4246).
    expect(await rowOf(id)).toMatchObject({ subscription, applied: false, why: null });
    expect(await nextBill(subscription)).toBe(700);
    expect(await c.listed()).toMatchObject({ price: { unitAmount: 700 }, held: true });
  });

  it('another plan costs its own price, and the price given ends with that purchase', async () => {
    const [p, other] = [await plan(), await plan()];
    const c = await company(p.key, await p.sell({ amountMinor: 900 }));
    await other.sell({ amountMinor: 2000 });
    const id = await give(c, await p.ready({ amountMinor: 700 }));
    expect(await c.listed(other.key)).toMatchObject({ price: { unitAmount: 2000 } });
    const session = await c.page(other.key);
    expect(asked(session)).toBe(2000);
    // Looking at another plan ends nothing.
    expect(await rowOf(id)).toMatchObject({ applied: false, why: null });
    const subscription = await c.pay(session);
    expect(itemOf(subscription)).toEqual([2000, 1]);
    expect(await rowOf(id)).toMatchObject({ applied: false, why: 'plan_changed' });
  });

  it('a payment page opened before is replaced at the next press', async () => {
    const p = await plan();
    const c = await company(p.key, await p.sell({ amountMinor: 900 }));
    const old = await c.page();
    expect(asked(old)).toBe(900);
    await give(c, await p.ready({ amountMinor: 1200 }));
    const next = await c.page();
    expect(next).not.toBe(old);
    expect(asked(next)).toBe(1200);
    expect(rig.mock.state.sessions.get(old)?.status).toBe('expired');
    expect(await c.page()).toBe(next);
  });

  it.each([
    ['a lower one', 700, null],
    ['a higher one', 1200, 14],
  ] as const)(
    'a page opened before is paid all the same: %s is still due for a later period',
    async (_, amountMinor, days) => {
      const p = await plan();
      const c = await company(p.key, await p.sell({ amountMinor: 900 }));
      const old = await c.page();
      const id = await give(c, await p.ready({ amountMinor }));
      const subscription = await c.pay(old);
      // Shown and charged as the page said.
      expect(itemOf(subscription)).toEqual([900, 1]);
      expect(await c.listed()).toMatchObject({ price: { unitAmount: 900 } });
      const row = await rowOf(id);
      expect(row).toMatchObject({ subscription, applied: false, why: null });
      expect(row.not_before && Math.round((row.not_before.getTime() - Date.now()) / DAY)).toBe(
        days,
      );
      expect(await nextBill(subscription)).toBe(900);
      // Every later event of the subscription notes its price again.
      expect(await rowOf(id)).toEqual(row);
    },
  );

  it('a former customer is shown and pays the price given', async () => {
    const p = await plan();
    const c = await company(p.key, await p.sell({ amountMinor: 900 }));
    await rig.mock.cancel(await c.pay(await c.page()));
    await p.sell({ amountMinor: 1500 });
    expect((await c.status()).toPay).toMatchObject({ unitAmount: 1500 });
    const id = await give(c, await p.ready({ amountMinor: 700 }));
    expect(await c.status()).toMatchObject({ subscribed: false, toPay: { unitAmount: 700 } });
    const session = await c.page();
    expect(asked(session)).toBe(700);
    const subscription = await c.pay(session);
    expect(await rowOf(id)).toMatchObject({ subscription, not_before: null, why: null });
  });
});

// The join with TOF1S09b. What the company is told is compared with what its payment page asks.
describe('a company that goes on with another offer', () => {
  /**
   * Puts the company on an offer of its plan whose next one is this; answers how it takes that one. Before its
   * first call: what it may do is kept for some seconds.
   */
  async function onOffer(c: Company, planKey: string, next: Omit<OfferOfTest, 'days'>) {
    const to = await offer({ ...next, days: null });
    await putOnOffer(c.tenantId, c.userId, await offer({ planKey, days: 14, next: to }), 10);
    await staffSay(c.tenantId, true);
    return async () => void ok(await c.call('billing.takeOffer', { offerId: to }));
  }

  it.each([
    ['without a price of its own', false],
    ['with a price of its own', true],
  ])('of the same plan, %s: the price staff gave stays, shown and paid', async (_, priced) => {
    const p = await plan();
    const c = await company(p.key, await p.sell({ amountMinor: 900 }));
    const id = await give(c, await p.ready({ amountMinor: 700 }));
    const own = await p.ready({ amountMinor: 800 });
    const goesOn = await onOffer(c, p.key, {
      planKey: p.key,
      ...(priced ? { price: own.id } : {}),
    });
    expect((await c.status()).toPay).toMatchObject({ unitAmount: 700 });
    await goesOn();
    expect(await rowOf(id)).toMatchObject({ applied: false, why: null });
    expect((await c.status()).toPay).toMatchObject({ unitAmount: 700 });
    const session = await c.page();
    expect(asked(session)).toBe(700);
    const subscription = await c.pay(session);
    expect(itemOf(subscription)).toEqual([700, 1]);
    expect(await rowOf(id)).toMatchObject({ subscription, not_before: null, why: null });
  });

  it.each([
    ['without a price of its own', false, 2000],
    ['with a price of its own', true, 1800],
  ])(
    'of another plan, %s: it pays that one, and the price staff gave is over',
    async (_, priced, amount) => {
      const [p, other] = [await plan(), await plan()];
      const c = await company(p.key, await p.sell({ amountMinor: 900 }));
      await other.sell({ amountMinor: 2000 });
      const id = await give(c, await p.ready({ amountMinor: 700 }));
      const own = await other.ready({ amountMinor: 1800 });
      const goesOn = await onOffer(c, p.key, {
        planKey: other.key,
        ...(priced ? { price: own.id } : {}),
      });
      expect((await c.status()).toPay).toMatchObject({ unitAmount: 700 });
      await goesOn();
      expect(await rowOf(id)).toMatchObject({ applied: false, why: 'plan_changed' });
      expect((await c.status()).toPay).toMatchObject({ unitAmount: amount });
      const session = await c.page(other.key);
      expect(asked(session)).toBe(amount);
      expect(itemOf(await c.pay(session))).toEqual([amount, 1]);
    },
  );

  it.each([
    ['a page opened before', true],
    ['the plan chosen again', false],
  ])(
    'and then buys the plan it left, by %s: it pays what it was shown, and no other price is due for it',
    async (_, before) => {
      const [p, other] = [await plan(), await plan()];
      const c = await company(p.key, await p.sell({ amountMinor: 900 }));
      await other.sell({ amountMinor: 2000 });
      const goesOn = await onOffer(c, p.key, { planKey: other.key });
      const old = await c.page();
      const id = await give(c, await p.ready({ amountMinor: 1200 }));
      await goesOn();
      if (!before) expect(await c.listed()).toMatchObject({ price: { unitAmount: 900 } });
      const session = before ? old : await c.page();
      expect(asked(session)).toBe(900);
      const subscription = await c.pay(session);
      expect(itemOf(subscription)).toEqual([900, 1]);
      expect(await rowOf(id)).toMatchObject({
        subscription: null,
        applied: false,
        why: 'plan_changed',
      });
      expect(await nextBill(subscription)).toBe(900);
    },
  );
});

describe('a company with a subscription', () => {
  it('is charged nothing else yet: what it sees, one more user and its next bill are at the price it pays', async () => {
    for (const amountMinor of [700, 1200]) {
      const p = await plan();
      const c = await company(p.key, await p.sell({ amountMinor: 900 }));
      const subscription = await c.pay(await c.page());
      const id = await give(c, await p.ready({ amountMinor }), subscription);
      const invoices = rig.mock.state.invoices.size;
      expect(await c.listed()).toMatchObject({ price: { unitAmount: 900 } });
      expect(await c.status()).toMatchObject({ subscribed: true });
      expect(await c.status()).not.toHaveProperty('toPay');
      const change = { planKey: p.key, seats: 2 };
      const said = ok<{
        next: { amount: number };
        dueNow: unknown;
        prorationDate: number;
      }>(await c.call('billing.preview', change));
      expect(said.next.amount).toBe(1800);
      expect(rig.mock.state.invoices.size).toBe(invoices);
      const { dueNow, prorationDate } = said;
      ok(await c.call('billing.change', { ...change, dueNow, prorationDate }));
      expect(itemOf(subscription)).toEqual([900, 2]);
      expect(await nextBill(subscription)).toBe(1800);
      expect(await rowOf(id)).toMatchObject({ subscription, applied: false, why: null });
    }
  });

  it('that ends before the change: the price of now is shown and asked, never the one given', async () => {
    const p = await plan();
    const c = await company(p.key, await p.sell({ amountMinor: 900 }));
    const subscription = await c.pay(await c.page());
    const id = await give(c, await p.ready({ amountMinor: 700 }), subscription);
    await p.sell({ amountMinor: 1500 });
    await rig.mock.cancel(subscription);
    expect((await c.status()).toPay).toMatchObject({ unitAmount: 1500 });
    const session = await c.page();
    expect(asked(session)).toBe(1500);
    await c.pay(session);
    expect(await rowOf(id)).toMatchObject({ applied: false, why: 'subscription_over' });
  });
});
