// A change of seats keeps the price the company pays (TOF2S01, Q42.207), through `billing.preview` and
// `billing.change`: whatever its plan is sold at now, and whether its own price is still active or has a
// lookup key. Another plan costs that plan's price in use. Every company here pays 10.00 EUR a month for
// each of its seats and half of its period is over, so a seat more costs 5.00 now. Stripe is the stand-in.
import type * as db from '@erp/db';
import { platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { stripeClient } from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { auditOf, platformSql } from './once-support.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  grantSelfService,
  paidTenant,
  planKeyOf,
  subscriptionsOf,
  testPlan,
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

const HALF_MONTH = 15 * 86_400;
const eur = (amount: number) => ({ amount, currency: 'eur' });

interface Preview {
  dueNow: { amount: number; currency: string };
  credit?: { amount: number; currency: string };
  next: { amount: number; currency: string; at: string };
  prorationDate: number;
  price?: { unitAmount: number; currency: string; interval: string; tax: string };
}
type Answer = { status: number; data: unknown };
type Update = (...args: unknown[]) => Promise<Stripe.Subscription>;

let rig: BillingRig;

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
}, 60_000);
afterEach(() => {
  over.api = {};
  vi.restoreAllMocks();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

// ---- Prices, as the stand-in holds them: the price itself and the copy in every subscription's item ----

const subscriptionOf = (id: string) => rig.mock.state.subscriptions.get(id) as Stripe.Subscription;
const itemOf = (id: string) => subscriptionOf(id).items.data[0] as Stripe.SubscriptionItem;

/** Sets fields of a price, in the subscriptions that have it too. */
function setPrice(id: string, fields: Partial<Pick<Stripe.Price, 'active' | 'lookup_key'>>): void {
  Object.assign(rig.mock.state.prices.get(id), fields);
  for (const sub of rig.mock.state.subscriptions.values() as Iterable<Stripe.Subscription>) {
    for (const { price } of sub.items.data) if (price.id === id) Object.assign(price, fields);
  }
}
const addPrice = (key: string, amount: number): string =>
  rig.mock.addPrice({ lookup_key: key, unit_amount: amount }).id;
const priceIdOf = (key: string): string => {
  const prices = [...rig.mock.state.prices.values()] as Stripe.Price[];
  const found = prices.find((price) => price.lookup_key === key && price.active);
  if (!found) throw new Error(`no price of ${key}`);
  return found.id;
};
/** A new price of the plan, which takes the lookup key of the one before. */
function newPrice(key: string, amount: number): string {
  setPrice(priceIdOf(key), { lookup_key: null });
  return addPrice(key, amount);
}
let made = 0;
/** A price that never had a lookup key of a plan, as a price line will have none. */
function keylessPrice(amount: number): string {
  made += 1;
  const id = addPrice(`throw-away-${made}`, amount);
  setPrice(id, { lookup_key: null });
  return id;
}

// ---- A company ----

const setPlan = (tenantId: string, plan: string) =>
  platformSql('update platform.tenants set plan_key = $2 where id = $1::uuid', [tenantId, plan]);

/** A company on `plan` with `seats` seats at the price `priceId` (default: the plan's), and its billing user. */
async function company(plan: string, { seats = 2, priceId = priceIdOf(plan) } = {}) {
  const { tenantId, subscriptionId, ownerEmail, host } = await paidTenant(rig, seats);
  await grantSelfService(tenantId);
  await setPlan(tenantId, plan);
  Object.assign(itemOf(subscriptionId), {
    price: structuredClone(rig.mock.state.prices.get(priceId)),
  });
  halfOver(subscriptionId);
  const owner = await signInAs(ownerEmail, host);
  const call = (procedure: string, input?: unknown): Promise<Answer> =>
    testApp().as(owner, host).call(procedure, input);
  const preview = async (planKey: string, wanted: number): Promise<Preview> => {
    const res = await call('billing.preview', { planKey, seats: wanted });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return res.data as Preview;
  };
  return {
    tenantId,
    subscriptionId,
    call,
    preview,
    /** Makes the change with the figures of `said`, as the page does. */
    change: (planKey: string, wanted: number, { prorationDate, dueNow }: Preview) =>
      call('billing.change', { planKey, seats: wanted, prorationDate, dueNow }),
  };
}
type Company = Awaited<ReturnType<typeof company>>;

/** Half of the period is over, and nothing waits for the next invoice. */
function halfOver(subscriptionId: string): void {
  const start = Math.floor(Date.now() / 1000) - HALF_MONTH;
  Object.assign(subscriptionOf(subscriptionId), { billing_cycle_anchor: start });
  Object.assign(itemOf(subscriptionId), {
    current_period_start: start,
    current_period_end: start + 2 * HALF_MONTH,
  });
  rig.mock.state.pending.delete(subscriptionId);
}

/** The answer: what was changed to, or the refusal's code, or the status. */
function heard({ status, data }: Answer): unknown {
  if (status === 200) return data;
  const issues = (data as { data?: { issues?: { code: string }[] } }).data?.issues;
  return issues?.[0]?.code ?? status;
}

interface Invoice {
  amount_due: number;
  billing_reason: string;
  lines: { data: { pricing: { price_details: { price: string } } }[] };
  parent: { subscription_details: { subscription: string } };
}
/** The invoices of changes of the subscription: each is money taken from the company. */
const charges = ({ subscriptionId }: Company): Invoice[] =>
  ([...rig.mock.state.invoices.values()] as Invoice[]).filter(
    (invoice) =>
      invoice.billing_reason === 'subscription_update' &&
      invoice.parent.subscription_details.subscription === subscriptionId,
  );
const pricesOn = (invoice: Invoice | undefined) => [
  ...new Set(invoice?.lines.data.map((line) => line.pricing.price_details.price)),
];

/** What Stripe charges for and what the platform holds. */
async function expectState(
  co: Company,
  state: { plan: string; seats: number; priceId: string },
): Promise<void> {
  const [row] = await subscriptionsOf(co.tenantId);
  const item = itemOf(co.subscriptionId);
  expect({
    plan: await planKeyOf(co.tenantId),
    seats: [row?.seats, item.quantity],
    priceId: item.price.id,
  }).toEqual({ ...state, seats: [state.seats, state.seats] });
}
const audited = async (co: Company) =>
  (await auditOf(co.tenantId))
    .filter((row) => row.action === 'billing.change')
    .map((row) => {
      const { before, after } = row.detail as { before: unknown; after: unknown };
      return { before, after };
    });

/** Delivers the events that were held back, each as often as said; answers how many there were. */
async function deliverHeld(times = 1): Promise<number> {
  const events = rig.held.splice(0);
  for (const event of events) {
    for (let n = 0; n < times; n += 1) {
      expect((await rig.post(JSON.parse(event))).status).toBe(200);
    }
  }
  return events.length;
}

/** Replaces the call by which `billing.change` asks Stripe; `ask` makes the real one. */
function onUpdate(instead: (ask: () => Promise<Stripe.Subscription>) => Promise<unknown>) {
  const { subscriptions } = stripeClient();
  const real = subscriptions.update.bind(subscriptions) as unknown as Update;
  return vi
    .spyOn(subscriptions, 'update')
    .mockImplementation(((...args: unknown[]) => instead(() => real(...args))) as never);
}
/** Another price put on the subscription at Stripe, not through us. */
const changeAtStripe = (co: Company, priceId: string) =>
  rig.stripe.subscriptions.update(co.subscriptionId, {
    items: [{ id: itemOf(co.subscriptionId).id, price: priceId }],
    proration_behavior: 'none',
  });

/** `since`: what happened to the plan, or to the price `held` that the company pays, after it bought. */
interface Case {
  name: string;
  public?: boolean;
  /** The company's price never had a lookup key; the plan is sold at 14.00. */
  keyless?: boolean;
  since: (plan: string, held: string) => unknown;
}
const cases: Case[] = [
  {
    name: 'the plan got a dearer price, which took the lookup key',
    since: (plan) => newPrice(plan, 1400),
  },
  {
    name: 'the plan got a cheaper price, which took the lookup key',
    since: (plan) => newPrice(plan, 600),
  },
  {
    name: 'the price never had a lookup key and is archived',
    keyless: true,
    since: (_, held) => setPrice(held, { active: false }),
  },
  {
    name: 'the price is archived with its lookup key, and the plan has no active one',
    since: (_, held) => setPrice(held, { active: false }),
  },
  {
    name: 'the plan is not public and got a dearer price',
    public: false,
    since: (plan) => newPrice(plan, 1400),
  },
  {
    name: 'the plan is retired and got a dearer price',
    since: async (plan) => {
      newPrice(plan, 1400);
      await platformSql(`update platform.plans set status = 'retired' where key = $1`, [plan]);
    },
  },
];
/** A company with `seats` seats in the state of the case. */
async function arranged(c: Case, seats: number) {
  const plan = await testPlan(rig, 'skown', {
    unitAmount: c.keyless ? 1400 : 1000,
    public: c.public ?? true,
  });
  const held = c.keyless ? keylessPrice(1000) : priceIdOf(plan);
  const co = await company(plan, { seats, priceId: held });
  await c.since(plan, held);
  return { co, plan, held };
}

describe('on its own plan the company keeps its price', () => {
  it.each(cases)('$name: a user is added', async (c) => {
    const { co, ...own } = await arranged(c, 2);

    const said = await co.preview(own.plan, 3);
    expect(said.dueNow).toEqual(eur(500));
    expect(said.next).toMatchObject(eur(3000));
    expect(said).not.toHaveProperty('credit');
    const answer = await rig.hold(() => co.change(own.plan, 3, said));
    expect(heard(answer)).toEqual({ planKey: own.plan, seats: 3 });
    const invoices = charges(co);
    expect(invoices.map((invoice) => invoice.amount_due)).toEqual([500]);
    expect(pricesOn(invoices[0])).toEqual([own.held]);
    const now = { plan: own.plan, seats: 3, priceId: own.held };
    await expectState(co, now);
    expect(await audited(co)).toEqual([
      { before: { planKey: own.plan, seats: 2 }, after: { planKey: own.plan, seats: 3 } },
    ]);

    // The events of the change, each delivered twice.
    expect(await deliverHeld(2)).toBe(2);
    await expectState(co, now);
    expect(charges(co)).toHaveLength(1);
    expect((await rig.mock.renew(co.subscriptionId, 'paid')).amount_due).toBe(3000);
    await expectState(co, now);
  });

  it.each(cases)('$name: a user is removed', async (c) => {
    const { co, ...own } = await arranged(c, 3);

    const said = await co.preview(own.plan, 2);
    expect(said.dueNow).toEqual(eur(0));
    expect(said.credit).toEqual(eur(500));
    // Two seats for the next month, less half a month of the third one.
    expect(said.next).toMatchObject(eur(1500));
    const answer = await rig.hold(() => co.change(own.plan, 2, said));
    expect(heard(answer)).toEqual({ planKey: own.plan, seats: 2 });
    expect(charges(co)).toEqual([]);
    const now = { plan: own.plan, seats: 2, priceId: own.held };
    await expectState(co, now);
    expect(await audited(co)).toEqual([
      { before: { planKey: own.plan, seats: 3 }, after: { planKey: own.plan, seats: 2 } },
    ]);

    expect(await deliverHeld(2)).toBe(1);
    await expectState(co, now);
    expect((await rig.mock.renew(co.subscriptionId, 'paid')).amount_due).toBe(1500);
    await expectState(co, now);
  });
});

describe('another plan', () => {
  it.each([
    { seats: 2, due: 2000, next: 6000, back: { credit: 1600, next: 1200 } },
    { seats: 3, due: 3500, next: 9000, back: { credit: 2400, next: 1800 } },
  ])(
    'costs its price of now, with $seats seats; so does the plan that was left',
    async ({ seats, due, next, back }) => {
      const plan = await testPlan(rig, 'skleft', { unitAmount: 1000 });
      const other = await testPlan(rig, 'skother', { unitAmount: 2000 });
      const co = await company(plan);
      const planNow = newPrice(plan, 1400);
      const otherNow = newPrice(other, 3000);

      const said = await co.preview(other, seats);
      expect(said.dueNow).toEqual(eur(due));
      expect(said.next).toMatchObject(eur(next));
      expect(heard(await co.change(other, seats, said))).toEqual({ planKey: other, seats });
      expect(charges(co).map((invoice) => invoice.amount_due)).toEqual([due]);
      await expectState(co, { plan: other, seats, priceId: otherNow });

      halfOver(co.subscriptionId);
      const again = await co.preview(plan, seats);
      expect(again.dueNow).toEqual(eur(0));
      expect(again.credit).toEqual(eur(back.credit));
      expect(again.next).toMatchObject(eur(back.next));
      expect(heard(await co.change(plan, seats, again))).toEqual({ planKey: plan, seats });
      await expectState(co, { plan, seats, priceId: planNow });
    },
  );
});

describe("the platform's plan is not the one of the price held", () => {
  it.each(['the plan of the platform', 'the plan of the price'])(
    'it was set by hand; asked for: %s',
    async (asked) => {
      const plan = await testPlan(rig, 'skpaid', { unitAmount: 1000 });
      const byHand = await testPlan(rig, 'skhand', { unitAmount: 3000 });
      const co = await company(plan);
      const held = priceIdOf(plan);
      await setPlan(co.tenantId, byHand);
      const planKey = asked === 'the plan of the price' ? plan : byHand;

      const said = await co.preview(planKey, 3);
      expect(said.dueNow).toEqual(eur(500));
      expect(said.next).toMatchObject(eur(3000));
      // The company pays for `plan`, so that is what it has, and what it is told.
      expect(heard(await co.change(planKey, 3, said))).toEqual({ planKey: plan, seats: 3 });
      expect(charges(co).map((invoice) => invoice.amount_due)).toEqual([500]);
      await expectState(co, { plan, seats: 3, priceId: held });
      expect((await audited(co)).map((row) => row.after)).toEqual([{ planKey: plan, seats: 3 }]);
    },
  );

  it('the plan was changed at Stripe and the event is still on its way', async () => {
    const plan = await testPlan(rig, 'skbefore', { unitAmount: 1000 });
    const next = await testPlan(rig, 'skafter', { unitAmount: 3000 });
    const co = await company(plan);
    await rig.hold(() => changeAtStripe(co, priceIdOf(next)));
    expect(await planKeyOf(co.tenantId)).toBe(plan);

    const said = await co.preview(plan, 3);
    expect(said.dueNow).toEqual(eur(1500));
    expect(said.next).toMatchObject(eur(9000));
    const answer = await rig.hold(() => co.change(plan, 3, said));
    expect(heard(answer)).toEqual({ planKey: next, seats: 3 });
    expect(charges(co).map((invoice) => invoice.amount_due)).toEqual([1500]);
    const now = { plan: next, seats: 3, priceId: priceIdOf(next) };
    await expectState(co, now);
    expect((await audited(co)).map((row) => row.after)).toEqual([{ planKey: next, seats: 3 }]);
    expect(await deliverHeld()).toBe(3);
    await expectState(co, now);
  });

  it('the price has a lookup key no plan has: the plan stays', async () => {
    const plan = await testPlan(rig, 'skstays', { unitAmount: 1400 });
    const held = addPrice('sk-no-such-plan', 1000);
    const co = await company(plan, { priceId: held });
    const said = await co.preview(plan, 3);
    expect(said.dueNow).toEqual(eur(500));
    expect(said.next).toMatchObject(eur(3000));
    expect(heard(await co.change(plan, 3, said))).toEqual({ planKey: plan, seats: 3 });
    expect(charges(co).map((invoice) => invoice.amount_due)).toEqual([500]);
    await expectState(co, { plan, seats: 3, priceId: held });
    expect((await audited(co)).map((row) => row.after)).toEqual([{ planKey: plan, seats: 3 }]);
  });
});

describe('something else at the same moment', () => {
  /**
   * A company on `plan`, and `next`, whose price loses its lookup key (`loseKey`) when Stripe is asked for
   * the change: after the server read it, which it does afresh at every change (TOF2S07).
   */
  async function leaving() {
    const plan = await testPlan(rig, 'skfrom', { unitAmount: 1000 });
    const next = await testPlan(rig, 'skto', { unitAmount: 3000 });
    const co = await company(plan);
    const said = await co.preview(next, 2);
    const priceId = priceIdOf(next);
    return { plan, next, co, said, priceId, loseKey: () => newPrice(next, 3500) };
  }

  it('seats changed while a change of plan is made and not saved: the company ends on the plan it pays', async () => {
    const { plan, next, co, said, priceId, loseKey } = await leaving();
    let seats: unknown;
    let outer = true;
    const asked = onUpdate(async (ask) => {
      if (outer) loseKey();
      const answer = await ask();
      if (outer) {
        outer = false;
        seats = heard(await co.change(plan, 3, await co.preview(plan, 3)));
      }
      return answer;
    });
    expect(heard(await co.change(next, 2, said))).toBe('changed_meanwhile');
    // The platform had not saved the new plan yet.
    expect(seats).toEqual({ planKey: plan, seats: 3 });
    expect(asked).toHaveBeenCalledTimes(2);
    // To the other plan 20.00 for the half month, then a third seat of it.
    expect(charges(co).map((invoice) => invoice.amount_due)).toEqual([2000, 1500]);
    await expectState(co, { plan: next, seats: 3, priceId });
  });

  it('seats decided on the plan before, saved after the new one: the new plan stays', async () => {
    const { plan, next, co, said, priceId, loseKey } = await leaving();
    const planMade = Promise.withResolvers<void>();
    const seatsMade = Promise.withResolvers<void>();
    let planDone: Promise<Answer> | undefined;
    let first = true;
    onUpdate(async (ask) => {
      const mine = first;
      first = false;
      if (mine) loseKey();
      const answer = await ask();
      if (mine) {
        planMade.resolve();
        await seatsMade.promise;
      } else {
        // The change of plan is saved now, before this change of seats is.
        seatsMade.resolve();
        await planDone;
        expect(await planKeyOf(co.tenantId)).toBe(next);
      }
      return answer;
    });
    planDone = co.change(next, 2, said);
    await planMade.promise;
    const seats = await co.change(plan, 3, await co.preview(plan, 3));
    expect(heard(await planDone)).toBe('changed_meanwhile');
    expect(heard(seats)).toEqual({ planKey: next, seats: 3 });
    expect((await audited(co)).map((row) => row.after)).toEqual(
      expect.arrayContaining([
        { planKey: next, seats: 2 },
        { planKey: next, seats: 3 },
      ]),
    );
    await expectState(co, { plan: next, seats: 3, priceId });
  });

  it('the other plan, a cheaper one, got a new price after the preview: nothing is changed, and it is told as another amount', async () => {
    const plan = await testPlan(rig, 'skdear', { unitAmount: 1000 });
    const next = await testPlan(rig, 'skcheap', { unitAmount: 400 });
    const co = await company(plan);
    const held = priceIdOf(plan);
    const said = await co.preview(next, 2);
    // Nothing is due now for less, at 4.00 or at 7.00: the amount alone cannot tell the two apart.
    expect(said.dueNow).toEqual(eur(0));
    // The next second, so that "after the preview" can be told by the second the preview names.
    while (Math.floor(Date.now() / 1000) <= said.prorationDate) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const now = newPrice(next, 700);
    expect(heard(await co.change(next, 2, said))).toBe('amount_changed');
    await expectState(co, { plan, seats: 2, priceId: held });
    // Shown again, it is the price of now, and that one is agreed to.
    const again = await co.preview(next, 2);
    expect(again.dueNow).toEqual(eur(0));
    expect(again.credit?.amount).not.toBe(said.credit?.amount);
    expect(heard(await co.change(next, 2, again))).toEqual({ planKey: next, seats: 2 });
    await expectState(co, { plan: next, seats: 2, priceId: now });
  });

  it('the price changes at Stripe after the last look: told so, and the platform follows Stripe', async () => {
    const plan = await testPlan(rig, 'sklook', { unitAmount: 1000 });
    const next = await testPlan(rig, 'skmoved', { unitAmount: 3000 });
    const co = await company(plan);
    const said = await co.preview(plan, 3);
    const asked = onUpdate((ask) =>
      rig.hold(async () => {
        await changeAtStripe(co, priceIdOf(next));
        return ask();
      }),
    );
    expect(heard(await co.change(plan, 3, said))).toBe('changed_meanwhile');
    expect(asked).toHaveBeenCalledTimes(1);
    const now = { plan: next, seats: 3, priceId: priceIdOf(next) };
    await expectState(co, now);
    expect(await deliverHeld()).toBe(3);
    await expectState(co, now);
    expect(charges(co)).toHaveLength(1);
  });
});

describe('the page sends back the price it was shown (TOF2S08b)', () => {
  /** The change as the page makes it: with the second, the amount due now and the price of `said`. */
  const shown = (co: Company, planKey: string, seats: number, said: Preview) => {
    const { prorationDate, dueNow, price } = said;
    return co.call('billing.change', { planKey, seats, prorationDate, dueNow, price });
  };

  it('the lookup key of a cheaper plan went to an older price after the preview: nothing is changed', async () => {
    const plan = await testPlan(rig, 'skshown', { unitAmount: 1000 });
    const next = await testPlan(rig, 'skolder', { unitAmount: 400 });
    // Made before the preview: the second it was made in says nothing.
    const older = keylessPrice(700);
    const co = await company(plan);
    const held = priceIdOf(plan);
    const said = await co.preview(next, 2);
    expect(said).toMatchObject({ dueNow: eur(0), price: { unitAmount: 400 } });
    setPrice(priceIdOf(next), { lookup_key: null });
    setPrice(older, { lookup_key: next });
    expect(heard(await shown(co, next, 2, said))).toBe('amount_changed');
    await expectState(co, { plan, seats: 2, priceId: held });
    const again = await co.preview(next, 2);
    expect(again.price?.unitAmount).toBe(700);
    expect(heard(await shown(co, next, 2, again))).toEqual({ planKey: next, seats: 2 });
    await expectState(co, { plan: next, seats: 2, priceId: older });
  });

  it('a right change is made: a held price without a lookup key, one in parts of our smallest unit, one that cannot be said', async () => {
    const plan = await testPlan(rig, 'skright', { unitAmount: 1400 });
    // Without a lookup key, and archived: the price is said from the subscription alone.
    const keyless = keylessPrice(1000);
    setPrice(keyless, { active: false });
    const a = await company(plan, { priceId: keyless });
    const first = await a.preview(plan, 3);
    expect(first.price).toEqual({
      unitAmount: 1000,
      currency: 'eur',
      interval: 'month',
      tax: expect.any(String),
    });
    expect(heard(await shown(a, plan, 3, first))).toEqual({ planKey: plan, seats: 3 });
    await expectState(a, { plan, seats: 3, priceId: keyless });

    // 2990.50 HUF: told rounded up, and the same rounded amount comes back.
    const parts = keylessPrice(1000);
    Object.assign(rig.mock.state.prices.get(parts) as object, {
      currency: 'huf',
      unit_amount: 299050,
    });
    const b = await company(plan, { priceId: parts });
    const second = await b.preview(plan, 3);
    expect(second.price).toMatchObject({ unitAmount: 2991, currency: 'huf' });
    expect(heard(await shown(b, plan, 3, second))).toEqual({ planKey: plan, seats: 3 });

    // Each three months: no price is said, none comes back, and the change is made.
    const c = await company(plan, { priceId: keyless });
    Object.assign(itemOf(c.subscriptionId).price.recurring as object, { interval_count: 3 });
    const third = await c.preview(plan, 3);
    expect(third.price).toBeUndefined();
    expect(heard(await shown(c, plan, 3, third))).toEqual({ planKey: plan, seats: 3 });
  });
});

describe('what Stripe is asked', () => {
  it('names the price only when the plan changes; the preview and the change ask the same', async () => {
    const plan = await testPlan(rig, 'skwords', { unitAmount: 1000 });
    const other = await testPlan(rig, 'skwordsto', { unitAmount: 3000 });
    const co = await company(plan);
    newPrice(plan, 1400);
    const { id } = itemOf(co.subscriptionId);
    const previews = vi.spyOn(stripeClient().invoices, 'createPreview');
    const updates = vi.spyOn(stripeClient().subscriptions, 'update');
    for (const [planKey, seats, item] of [
      [plan, 3, { id, quantity: 3 }],
      [plan, 2, { id, quantity: 2 }],
      [other, 2, { id, price: priceIdOf(other), quantity: 2 }],
      [plan, 3, { id, price: priceIdOf(plan), quantity: 3 }],
    ] as const) {
      previews.mockClear();
      updates.mockClear();
      const said = await co.preview(planKey, seats);
      const shown = previews.mock.calls[0]?.[0];
      previews.mockClear();
      expect(heard(await co.change(planKey, seats, said))).toEqual({ planKey, seats });
      const again = previews.mock.calls[0]?.[0];
      expect(updates).toHaveBeenCalledTimes(1);
      const [subscription, terms] = updates.mock.calls[0] ?? [];
      expect(terms?.items).toEqual([item]);
      for (const preview of [shown, again]) {
        expect(preview?.subscription).toBe(subscription);
        expect(preview?.subscription_details).toEqual(terms);
      }
    }
  });
});

describe('the plan of the company cannot be read', () => {
  const down = () => Promise.reject(new Error('no answer'));

  it('before the change, and the price has no lookup key: an error, and Stripe is asked for no change', async () => {
    const plan = await testPlan(rig, 'skdown', { unitAmount: 1000 });
    const co = await company(plan);
    const held = priceIdOf(plan);
    newPrice(plan, 1400);
    const said = await co.preview(plan, 3);
    const previews = vi.spyOn(stripeClient().invoices, 'createPreview');
    const updates = vi.spyOn(stripeClient().subscriptions, 'update');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    over.api = { tenant_own_plan: down };
    expect((await co.call('billing.preview', { planKey: plan, seats: 3 })).status).toBe(500);
    expect((await co.change(plan, 3, said)).status).toBe(500);
    expect(previews).not.toHaveBeenCalled();
    expect(updates).not.toHaveBeenCalled();
    expect(charges(co)).toEqual([]);
    await expectState(co, { plan, seats: 2, priceId: held });
  });

  it('after the change was made: it is logged, and the change is answered and on record', async () => {
    const plan = await testPlan(rig, 'skdownlate', { unitAmount: 1000 });
    const co = await company(plan);
    const held = priceIdOf(plan);
    newPrice(plan, 1400);
    const said = await co.preview(plan, 3);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const real = platformApi();
    let asked = false;
    over.api = {
      tenant_own_plan: (id: string) => (asked ? down() : real.tenant_own_plan(id)),
    };
    onUpdate((ask) => {
      asked = true;
      return ask();
    });
    expect(heard(await co.change(plan, 3, said))).toEqual({ planKey: plan, seats: 3 });
    expect(logged.mock.calls.map(([words]) => words)).toContain(
      'billing: the plan after a change could not be read',
    );
    expect((await audited(co)).map((row) => row.after)).toEqual([{ planKey: plan, seats: 3 }]);
    await expectState(co, { plan, seats: 3, priceId: held });
  });
});
