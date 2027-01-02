// What the client's API tells a company of prices (TOF2S08; Q42.207; O7 and O8 of
// docs/design/part-43.md 10.2): `billing.plans` its own price for its own plan and the price of now for the
// others, `billing.status` what the button "Pay" would sell, also without `billing.self_service`. Every
// amount here is compared with the one that is then charged. Stripe is the stand-in.
import { type PlanPrice, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, findOrCreateUser } from '../../src/auth/index.ts';
import { stripeClient } from '../../src/billing/index.ts';
import { TO_PAY_WAIT_MS } from '../../src/procedures/billing.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { unique } from '../request-path/support.ts';
import { linedPlan, retirePlans } from './price-lines.ts';
import {
  type BillingRig,
  billingRig,
  DOMAIN,
  ensureStandardPlan,
  grantSelfService,
  provisionForTest,
  supportCookie,
  type TestPlanOptions,
} from './support.ts';

let rig: BillingRig;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await retirePlans();
  vi.unstubAllEnvs();
  await rig?.close();
});

const plan = (options: TestPlanOptions = {}) => linedPlan(rig, 'hp', options);

interface Price {
  unitAmount: number;
  currency: string;
  interval: string;
  tax?: string;
}
interface Listed {
  key: string;
  price: Price | null;
  held?: true;
  otherCurrency?: boolean;
}
interface Status {
  plan: { key: string };
  seats: { used: number };
  billingUser: boolean;
  subscribed?: boolean;
  toPay?: Price & { seller?: string; seats: number; total: number };
  noPrice?: true;
}
interface Preview {
  dueNow: { amount: number; currency: string };
  next: { amount: number };
  prorationDate: number;
}
type Answer = { status: number; data: unknown };
const ok = <T>({ status, data }: Answer): T => {
  expect(status, JSON.stringify(data)).toBe(200);
  return data as T;
};

/** The company of a signup for the plan that never paid; with a line (in use now) the signup has it. */
async function company(planKey: string, line?: PlanPrice) {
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
  if (line) expect(await api.signup_set_price(signup.id, line.id)).toBe(true);
  await api.signup_mark_paid(signup.id);
  const tenantId = await provisionForTest(signup.id, rig.auth);
  const host = `${signup.subdomain}.${DOMAIN}`;
  const as = (session: { cookie: string }) => testApp().as(session, host);
  const owner = as(await signInAs(email, host));
  const call = (procedure: string, input?: unknown) => owner.call(procedure, input);
  return {
    tenantId,
    host,
    userId,
    as,
    call,
    status: async (client = owner) => ok<Status>(await client.call('billing.status')),
    plans: async () => ok<{ plans: Listed[] }>(await call('billing.plans')).plans,
    join: async () => {
      const other = `${unique('member')}@example.test`;
      await addOrganizationMember(tenantId, await findOrCreateUser(other));
      return as(await signInAs(other, host));
    },
    /** Pays on the payment page; answers the subscription. */
    buy: async (seats: number) => {
      const { url } = ok<{ url: string }>(await call('billing.checkout', { planKey, seats }));
      const id = url.split('/').at(-1) as string;
      await rig.mock.pay(id);
      return rig.mock.state.sessions.get(id)?.subscription as string;
    },
  };
}
type Company = Awaited<ReturnType<typeof company>>;

const listed = async (c: Company, key: string) => (await c.plans()).find((p) => p.key === key);
/** What the payment page then asks for, in all, when "Pay" is pressed with these users. */
async function asked(c: Company, planKey: string, seats: number): Promise<number> {
  const { url } = ok<{ url: string }>(await c.call('billing.checkout', { planKey, seats }));
  const session = rig.mock.state.sessions.get(url.split('/').at(-1) as string) as unknown as {
    _line_items: { price: string; quantity: number }[];
  };
  const [item] = session._line_items;
  const price = rig.mock.state.prices.get(item?.price as string);
  return (price?.unit_amount as number) * (item?.quantity as number);
}
const subscriptionAt = (id: string) =>
  rig.mock.state.subscriptions.get(id) as unknown as Stripe.Subscription;
const away = () =>
  new (stripeClient().errors.StripeConnectionError)({
    type: 'api_error',
    message: 'stand-in: no answer',
  } as never);

describe('billing.plans', () => {
  it('O7: a company that pays sees its own amount after a price change, and pays it for one more user', async () => {
    const p = await plan();
    const line = await p.sell({ amountMinor: 900 });
    const c = await company(p.key, line);
    await grantSelfService(c.tenantId);
    const id = await c.buy(1);
    expect(await listed(c, p.key)).not.toHaveProperty('held');
    await p.sell({ amountMinor: 1200, tax: 'inclusive' });
    expect(subscriptionAt(id).items.data[0]?.price.lookup_key).toBeNull();
    expect(await listed(c, p.key)).toMatchObject({
      price: { unitAmount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' },
      held: true,
    });
    const said = ok<Preview>(await c.call('billing.preview', { planKey: p.key, seats: 2 }));
    expect(said.next.amount).toBe(1800);
    const { prorationDate, dueNow } = said;
    const change = { planKey: p.key, seats: 2, prorationDate, dueNow };
    ok(await c.call('billing.change', change));
    const item = subscriptionAt(id).items.data[0];
    expect([item?.price.unit_amount, item?.quantity]).toEqual([900, 2]);
    await rig.mock.renew(id, 'paid');
    const invoices = [...rig.mock.state.invoices.values()] as unknown as Stripe.Invoice[];
    expect(invoices.at(-1)?.amount_paid).toBe(1800);
  });

  it('O7: a company on a trial sees and pays the price it was shown; another plan costs its price of now', async () => {
    const [p, other] = [await plan(), await plan()];
    const line = await p.sell({ amountMinor: 900 });
    await other.sell({ amountMinor: 2000 });
    const c = await company(p.key, line);
    await grantSelfService(c.tenantId);
    await p.sell({ amountMinor: 1200 });
    await other.sell({ amountMinor: 2500 });
    expect(await listed(c, p.key)).toMatchObject({ price: { unitAmount: 900 }, held: true });
    expect(await asked(c, p.key, 2)).toBe(1800);
    const second = await listed(c, other.key);
    expect(second).toMatchObject({ price: { unitAmount: 2500 } });
    expect(second).not.toHaveProperty('held');
    expect(await asked(c, other.key, 1)).toBe(2500);
  });

  it('O8: on a plan that is no longer public, or retired, it sees its plan with its price and changes its seats', async () => {
    const p = await plan();
    const line = await p.sell({ amountMinor: 900 });
    const c = await company(p.key, line);
    await grantSelfService(c.tenantId);
    const id = await c.buy(1);
    await p.sell({ amountMinor: 1200 });
    let seats = 1;
    for (const set of ['public = false', `status = 'retired'`]) {
      await sql(`update platform.plans set ${set} where key = $1`, [p.key]);
      const [first] = await c.plans();
      expect(first, set).toMatchObject({ key: p.key, price: { unitAmount: 900 }, held: true });
      seats += 1;
      const said = ok<Preview>(await c.call('billing.preview', { planKey: p.key, seats }));
      const { prorationDate, dueNow } = said;
      ok(await c.call('billing.change', { planKey: p.key, seats, prorationDate, dueNow }));
      const item = subscriptionAt(id).items.data[0];
      expect([item?.price.id, item?.quantity]).toEqual([line.stripePriceId, seats]);
    }
  });

  it('a plan in another currency than the one that is paid is marked, and its own is not', async () => {
    const [p, dollars] = [await plan(), await plan()];
    const c = await company(p.key, await p.sell({ amountMinor: 900 }));
    await grantSelfService(c.tenantId);
    await dollars.sell({ amountMinor: 1000, currency: 'USD' });
    await c.buy(1);
    expect(await listed(c, dollars.key)).toMatchObject({
      price: { currency: 'usd' },
      otherCurrency: true,
    });
    expect(await listed(c, p.key)).not.toHaveProperty('otherCurrency');
  });

  it('a plan that was given up is not listed for a subscription at the price of another one', async () => {
    const [gone, p] = [await plan(), await plan()];
    const c = await company(gone.key, await gone.sell({ amountMinor: 500 }));
    await grantSelfService(c.tenantId);
    const id = await c.buy(1);
    await sql(`update platform.plans set status = 'retired', public = false where key = $1`, [
      gone.key,
    ]);
    expect(await listed(c, gone.key)).toMatchObject({ price: { unitAmount: 500 } });
    // Staff moved it at Stripe and the event is not here yet: the preview refuses the old plan as well.
    const { stripePriceId } = await p.sell({ amountMinor: 900 });
    await p.sell({ amountMinor: 1200 });
    const item = subscriptionAt(id).items.data[0] as Stripe.SubscriptionItem;
    item.price = structuredClone(rig.mock.state.prices.get(stripePriceId as string)) as never;
    expect(await listed(c, gone.key)).toBeUndefined();
    const refused = await c.call('billing.preview', { planKey: gone.key, seats: 2 });
    expect(JSON.stringify(refused.data)).toContain('plan_not_available');
    expect(await listed(c, p.key)).toMatchObject({ price: { unitAmount: 900 }, held: true });
    const said = ok<Preview>(await c.call('billing.preview', { planKey: p.key, seats: 2 }));
    expect(said.next.amount).toBe(1800);
  });

  it('Stripe does not say what is paid: the own plan has no price, never the one of now; the others have theirs', async () => {
    const [p, other] = [await plan(), await plan()];
    const c = await company(p.key, await p.sell({ amountMinor: 900 }));
    await grantSelfService(c.tenantId);
    await c.buy(1);
    await p.sell({ amountMinor: 1200 });
    await other.sell({ amountMinor: 2000 });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(stripeClient().subscriptions, 'list').mockRejectedValue(away());
    const own = await listed(c, p.key);
    expect(own).toMatchObject({ price: null });
    expect(own).not.toHaveProperty('held');
    expect(await listed(c, other.key)).toMatchObject({ price: { unitAmount: 2000 } });
  });

  it('Stripe does not say the price of a plan sold by its lookup key: the answer fails, it does not say "no price"', async () => {
    const keyed = await plan({ unitAmount: 700 });
    const c = await company(keyed.key);
    await grantSelfService(c.tenantId);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const list = vi.spyOn(stripeClient().prices, 'list').mockRejectedValue(away());
    expect((await c.call('billing.plans')).status).toBe(500);
    list.mockRestore();
    expect(await listed(c, keyed.key)).toMatchObject({ price: { unitAmount: 700 } });
  });
});

describe('billing.status: what is to pay', () => {
  it('without billing.self_service: to the minor unit what the payment page asks, before and after a price change', async () => {
    const p = await plan({ features: ['core'] });
    const line = await p.sell({ amountMinor: 935, tax: 'inclusive' });
    const c = await company(p.key, line);
    expect((await c.call('billing.plans')).status).not.toBe(200);
    for (const users of [1, 2, 3]) {
      if (users > 1) await c.join();
      const { toPay, seats } = await c.status();
      expect(seats.used).toBe(users);
      expect(toPay).toEqual({
        unitAmount: 935,
        currency: 'eur',
        interval: 'month',
        tax: 'inclusive',
        seller: line.sellerName,
        seats: users,
        total: 935 * users,
      });
      expect(await asked(c, p.key, users)).toBe(toPay?.total);
      if (users === 2) await p.sell({ amountMinor: 1500 });
    }
  });

  it('a company that holds no price: the one of now, by a line or by the lookup key, for the smallest number', async () => {
    const [lined, keyed] = [
      await plan({ seatMin: 3 }),
      await plan({ seatMin: 2, unitAmount: 1100 }),
    ];
    await lined.sell({ amountMinor: 900 });
    const [a, b] = [await company(lined.key), await company(keyed.key)];
    await lined.sell({ amountMinor: 1000 });
    const said = (await a.status()).toPay;
    expect(said).toMatchObject({ unitAmount: 1000, seats: 3, total: 3000 });
    expect(await asked(a, lined.key, 3)).toBe(3000);
    const byKey = (await b.status()).toPay;
    expect(byKey).toMatchObject({ unitAmount: 1100, seats: 2, total: 2200, tax: 'unspecified' });
    expect(byKey).not.toHaveProperty('seller');
    expect(await asked(b, keyed.key, 2)).toBe(2200);
  });

  it('a company whose subscription ended holds no price: it is told, and pays, the one of now', async () => {
    const p = await plan();
    const c = await company(p.key, await p.sell({ amountMinor: 900 }));
    const id = await c.buy(1);
    await p.sell({ amountMinor: 1200 });
    await rig.mock.cancel(id);
    const said = await c.status();
    expect(said).toMatchObject({ subscribed: false, toPay: { unitAmount: 1200, total: 1200 } });
    expect(await asked(c, p.key, 1)).toBe(1200);
  });

  it('an amount we can only say rounded up, or one that divides the users: none is said, the payment page tells it', async () => {
    const [fraction, divided] = [
      await plan({ unitAmount: 299_050 }),
      await plan({ unitAmount: 1000 }),
    ];
    const keyed = (key: string) =>
      [...rig.mock.state.prices.values()].find((price) => price.lookup_key === key) as object;
    Object.assign(keyed(fraction.key), { currency: 'huf' });
    Object.assign(keyed(divided.key), { transform_quantity: { divide_by: 10, round: 'up' } });
    for (const { key } of [fraction, divided]) {
      const c = await company(key);
      await grantSelfService(c.tenantId);
      const said = await c.status();
      expect(said).toMatchObject({ plan: { key }, subscribed: false });
      expect(said).not.toHaveProperty('toPay');
      // There is a price, and it can be paid.
      expect(said).not.toHaveProperty('noPrice');
      // One user of 2990.50 HUF is told as 2991, never less than is charged; of ten users' price, nothing.
      const price = key === fraction.key ? { unitAmount: 2991, currency: 'huf' } : null;
      expect((await listed(c, key))?.price ?? null).toEqual(
        price && expect.objectContaining(price),
      );
      expect(await listed(c, key)).not.toHaveProperty('price.rounded');
    }
    // A whole amount of the same currency is said, in our units.
    Object.assign(keyed(fraction.key), { unit_amount: 299_000 });
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 6 * 60_000);
    const whole = await company(fraction.key);
    await whole.join();
    expect((await whole.status()).toPay).toMatchObject({ unitAmount: 2990, seats: 2, total: 5980 });
  });

  it('is for the billing user alone, signed in by themselves', async () => {
    const p = await plan();
    const c = await company(p.key, await p.sell({ amountMinor: 900 }));
    expect((await c.status()).toPay).toBeDefined();
    const member = await c.status(await c.join());
    expect(member.billingUser).toBe(false);
    expect(member).not.toHaveProperty('toPay');
    const support = await c.status(c.as(await supportCookie(c.userId, c.tenantId)));
    expect(support).not.toHaveProperty('toPay');
  });

  it('is absent where "Pay" would sell nothing: a subscription, no price, a retired plan, too many users', async () => {
    const paid = await plan();
    const payer = await company(paid.key, await paid.sell({ amountMinor: 900 }));
    await payer.buy(1);
    expect(await payer.status()).toMatchObject({ subscribed: true });
    expect(await payer.status()).not.toHaveProperty('toPay');
    expect(await payer.status()).not.toHaveProperty('noPrice');

    const priceless = await plan();
    const without = await company(priceless.key);
    const list = vi.spyOn(stripeClient().prices, 'list');
    expect(await without.status()).toMatchObject({ billingUser: true, noPrice: true });
    expect(await without.status()).not.toHaveProperty('toPay');
    // An open page asks every few seconds: the payment service is asked once.
    expect(list).toHaveBeenCalledTimes(1);
    list.mockRestore();
    const refused = await without.call('billing.checkout', { planKey: priceless.key, seats: 1 });
    expect(refused.data).toMatchObject({ data: { issues: [{ code: 'no_price' }] } });
    // Neither amount nor mark for a member, or for a support session.
    for (const other of [
      await without.join(),
      without.as(await supportCookie(without.userId, without.tenantId)),
    ]) {
      const said = await without.status(other);
      expect(said).not.toHaveProperty('toPay');
      expect(said).not.toHaveProperty('noPrice');
    }
    // A price that is given to it is told at the next question.
    await priceless.sell({ amountMinor: 900 });
    const priced = await without.status();
    expect(priced.toPay).toMatchObject({ total: 1800 });
    expect(priced).not.toHaveProperty('noPrice');

    const gone = await plan();
    const left = await company(gone.key, await gone.sell({ amountMinor: 900 }));
    await sql(`update platform.plans set status = 'retired' where key = $1`, [gone.key]);
    expect(await left.status()).not.toHaveProperty('toPay');
    expect(await left.status()).not.toHaveProperty('noPrice');

    const small = await plan({ seatMax: 1 });
    const crowd = await company(small.key, await small.sell({ amountMinor: 900 }));
    expect((await crowd.status()).toPay).toBeDefined();
    await crowd.join();
    expect(await crowd.status()).not.toHaveProperty('toPay');
  });

  it.each(['does not answer', 'takes too long'])(
    'Stripe %s: the rest is complete and in time; a line needs no answer',
    async (how) => {
      const [keyed, lined] = [await plan({ unitAmount: 1100 }), await plan()];
      const [b, a] = [
        await company(keyed.key),
        await company(lined.key, await lined.sell({ amountMinor: 900 })),
      ];
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const list = vi.spyOn(stripeClient().prices, 'list').mockImplementation((() =>
        how === 'does not answer'
          ? Promise.reject(away())
          : new Promise((_, reject) => {
              setTimeout(() => reject(away()), 4 * TO_PAY_WAIT_MS);
            })) as never);
      const began = performance.now();
      const said = await b.status();
      expect(performance.now() - began).toBeLessThan(3 * TO_PAY_WAIT_MS);
      expect(list).toHaveBeenCalled();
      expect(said).toMatchObject({
        plan: { key: keyed.key },
        seats: { used: 1 },
        billingUser: true,
        subscribed: false,
      });
      expect(said).not.toHaveProperty('toPay');
      // Not known is not "none".
      expect(said).not.toHaveProperty('noPrice');
      expect((await a.status()).toPay).toMatchObject({ total: 900 });
      list.mockRestore();
      expect((await b.status()).toPay).toMatchObject({ total: 1100 });
    },
  );
});
