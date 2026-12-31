// A tenant whose subscription has a seat item and a metered item (T06DS01b), with the metered item
// last and first: the webhook keeps the seat item's plan, seats, period and interval; the preview and
// `billing.change` price and change the seat item only; adding the metered item changes nothing.
import { closeConnections, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  currentSubscription,
  ensureMeteredItem,
  findMeter,
  previewChange,
  seatItem,
  subscriptionFields,
} from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  grantSelfService,
  type PaidTenant,
  paidTenant,
  planKeyOf,
  testPlan,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const DAY = 86_400;

let rig: BillingRig;
let plus = '';
let metered: Stripe.Price;

async function control<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${rig.mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}

/** The tenant's subscription row, whole but for the time it was written. */
async function rowOf(tenantId: string) {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select to_jsonb(s) - 'updated_at' as r from auth.subscription s
        where reference_id = $1::uuid`,
      [tenantId],
    ),
  );
  expect(rows).toHaveLength(1);
  return rows[0]?.r as Record<string, unknown>;
}

/** All that the platform keeps about the tenant's billing, and what its limits and state are. */
async function kept(tenantId: string) {
  const [platform] = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select to_jsonb(t) - 'updated_at' as tenant,
              (select to_jsonb(b) - 'updated_at' from platform.tenant_billing b
                where b.tenant_id = t.id) as billing
         from platform.tenants t where t.id = $1::uuid`,
      [tenantId],
    ),
  );
  return { row: await rowOf(tenantId), platform };
}

const seconds = (value: unknown): number => Date.parse(String(value)) / 1000;

beforeAll(async () => {
  rig = await billingRig();
  // The shared client of the process (used by the procedures) talks to this stand-in.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  plus = await testPlan(rig, 'tiplus', { unitAmount: 3000 });
  // Billed by the year here, so that an interval read from the wrong item would show.
  metered = await control<Stripe.Price>('/mock/prices', {
    lookup_key: 'standard.ai',
    unit_amount: 7,
    interval: 'year',
    usage_type: 'metered',
  });
}, 60_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

describe.each([
  { place: 'last', first: 'old', seatAt: 0 },
  { place: 'first', first: 'new', seatAt: 1 },
])('the metered item $place', ({ first, seatAt }) => {
  let paid: PaidTenant;
  let owner = { cookie: '' };
  let seatId = '';

  const stripeSub = () => rig.stripe.subscriptions.retrieve(paid.subscriptionId);
  const seatNow = async () => seatItem(await stripeSub()) as Stripe.SubscriptionItem;
  const meteredNow = async () => (await stripeSub()).items.data[1 - seatAt];
  const call = (procedure: string, input?: unknown) =>
    testApp().as(owner, paid.host).call(procedure, input);

  beforeAll(async () => {
    paid = await paidTenant(rig, 2);
    await grantSelfService(paid.tenantId);
    owner = await signInAs(paid.ownerEmail, paid.host);
    seatId = (await seatNow()).id;
    await control('/mock/subscription-items/order', { first });
  }, 60_000);

  it('the update event of POST /v1/subscription_items arrives and changes nothing of the tenant', async () => {
    const before = await kept(paid.tenantId);
    const status = (await call('billing.status')).data;
    const events = rig.mock.state.events.length;
    const item = await rig.stripe.subscriptionItems.create({
      subscription: paid.subscriptionId,
      price: metered.id,
    });
    // The stand-in also keeps the event itself (TAB2); what was sent is compared here.
    const sent = rig.mock.state.events.slice(events) as {
      id: string;
      type: string;
      status: number;
    }[];
    expect(sent.map(({ id, type, status: answer }) => ({ id, type, status: answer }))).toEqual([
      { id: expect.any(String), type: 'customer.subscription.updated', status: 200 },
    ]);
    const sub = await stripeSub();
    expect(sub.items.data).toHaveLength(2);
    expect(sub.items.data[seatAt]?.id).toBe(seatId);
    expect(sub.items.data[1 - seatAt]?.id).toBe(item.id);
    expect(await kept(paid.tenantId)).toEqual(before);
    expect((await call('billing.status')).data).toEqual(status);
    expect(await planKeyOf(paid.tenantId)).toBe('standard');
  });

  it('the webhook keeps the seats, period, interval and plan of the seat item', async () => {
    // The two items' periods differ here, so a period of the wrong item would show.
    const held = rig.mock.state.subscriptions.get(paid.subscriptionId);
    const other = held.items.data[1 - seatAt];
    other.current_period_start -= 5 * DAY;
    other.current_period_end += 5 * DAY;
    await rig.mock.setQuantity(paid.subscriptionId, 5);
    const seat = await seatNow();
    const row = await rowOf(paid.tenantId);
    expect(row).toMatchObject({ seats: 5, status: 'active', billing_interval: 'month' });
    expect(seconds(row.period_start)).toBe(seat.current_period_start);
    expect(seconds(row.period_end)).toBe(seat.current_period_end);
    expect(await planKeyOf(paid.tenantId)).toBe('standard');
    expect(subscriptionFields(await stripeSub())).toMatchObject({
      seats: 5,
      billingInterval: 'month',
      periodStart: new Date(seat.current_period_start * 1000),
    });

    // A plan change made at Stripe: the plan follows the seat item's price.
    const price = (await rig.stripe.prices.list({ lookup_keys: [plus], limit: 1 })).data[0];
    const change = (priceId: string, quantity: number) =>
      rig.stripe.subscriptions.update(paid.subscriptionId, {
        items: [{ id: seatId, price: priceId, quantity }],
        proration_behavior: 'none',
      });
    await change(price?.id as string, 5);
    expect(await planKeyOf(paid.tenantId)).toBe(plus);
    await change(seat.price.id, 2);
    expect(await planKeyOf(paid.tenantId)).toBe('standard');
    expect((await rowOf(paid.tenantId)).seats).toBe(2);
  });

  it('the current subscription is found with its seat item', async () => {
    const current = await currentSubscription(paid.tenantId, { stripe: rig.stripe });
    expect(current?.item.id).toBe(seatId);
  });

  it("the preview counts the seat item's lines only, also beside a line of the metered item", async () => {
    const sub = await stripeSub();
    const seat = await seatNow();
    const other = (await meteredNow()) as Stripe.SubscriptionItem;
    const price = (await rig.stripe.prices.list({ lookup_keys: [plus], limit: 1 })).data[0];
    const input = {
      customerId: sub.customer as string,
      subscriptionId: sub.id,
      itemId: seat.id,
      priceId: price?.id as string,
      quantity: 2,
      prorationDate: (seat.current_period_start + seat.current_period_end) / 2,
    };
    // Half a period: 2 × (3000 − 1500) / 2 now, then 2 × 3000.
    const expected = {
      dueNow: { amount: 1500, currency: 'eur' },
      next: { amount: 6000, currency: 'eur', at: seat.current_period_end },
      prorationDate: input.prorationDate,
    };
    expect(await previewChange(input, { stripe: rig.stripe })).toEqual(expected);

    // Stripe also lists the use of the period that is ending; the stand-in has no such line.
    const invoice = await rig.stripe.invoices.createPreview({
      subscription: sub.id,
      subscription_details: {
        items: [{ id: seat.id, price: input.priceId, quantity: 2 }],
        proration_date: input.prorationDate,
      },
    });
    const regular = invoice.lines.data.find(
      (l) => l.parent?.subscription_item_details?.subscription_item === seat.id,
    ) as Stripe.InvoiceLineItem;
    const use = (proration: boolean) => {
      const line = structuredClone(regular);
      line.amount = 777;
      line.period = { start: seat.current_period_start, end: seat.current_period_end };
      Object.assign(line.parent?.subscription_item_details ?? {}, {
        subscription_item: other.id,
        proration,
      });
      return line;
    };
    const lines = [use(false), use(true)];
    invoice.lines.data =
      seatAt === 0 ? [...invoice.lines.data, ...lines] : [...lines, ...invoice.lines.data];
    const stripe = { invoices: { createPreview: async () => invoice } } as unknown as Stripe;
    expect(await previewChange(input, { stripe })).toEqual(expected);
  });

  it('billing.preview and billing.change price and change the seat item only', async () => {
    const seat = await seatNow();
    const other = await meteredNow();
    const preview = await call('billing.preview', { planKey: plus, seats: 3 });
    expect(preview.status, JSON.stringify(preview.data)).toBe(200);
    const shown = preview.data as {
      dueNow: { amount: number };
      next: { amount: number; at: string };
      prorationDate: number;
    };
    expect(shown.next).toEqual({
      amount: 9000,
      currency: 'eur',
      at: new Date(seat.current_period_end * 1000).toISOString(),
    });
    // Almost a whole period left: 3 × 3000 − 2 × 1500, prorated to the second.
    expect(shown.dueNow.amount).toBeGreaterThan(5900);
    expect(shown.dueNow.amount).toBeLessThanOrEqual(6000);

    const res = await call('billing.change', {
      planKey: plus,
      seats: 3,
      prorationDate: shown.prorationDate,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const sub = await stripeSub();
    expect(sub.items.data).toHaveLength(2);
    expect(sub.items.data[seatAt]).toMatchObject({
      id: seatId,
      quantity: 3,
      price: { lookup_key: plus },
    });
    expect(await meteredNow()).toEqual(other);
    expect(rig.mock.state.invoices.get(sub.latest_invoice as string)).toMatchObject({
      billing_reason: 'subscription_update',
      amount_due: shown.dueNow.amount,
    });
    expect(await planKeyOf(paid.tenantId)).toBe(plus);
    const row = await rowOf(paid.tenantId);
    expect(row).toMatchObject({ seats: 3, billing_interval: 'month' });
    expect(seconds(row.period_end)).toBe(seat.current_period_end);
  });
});

describe('the interval of the two items', () => {
  /** A tenant that pays for its seats at `planKey`, and its calls. */
  async function tenantOn(planKey: string) {
    const paid = await paidTenant(rig, 2);
    await grantSelfService(paid.tenantId);
    const owner = await signInAs(paid.ownerEmail, paid.host);
    const call = (procedure: string, input?: unknown) =>
      testApp().as(owner, paid.host).call(procedure, input);
    const sub = () => rig.stripe.subscriptions.retrieve(paid.subscriptionId);
    if (planKey !== 'standard') {
      const change = await call('billing.change', {
        planKey,
        seats: 2,
        prorationDate: Math.floor(Date.now() / 1000),
      });
      expect(change.status, JSON.stringify(change.data)).toBe(200);
    }
    return { paid, call, sub };
  }
  const priceOf = (key: string, interval: string) =>
    control<Stripe.Price>('/mock/prices', {
      lookup_key: key,
      unit_amount: 7,
      interval,
      usage_type: 'metered',
    });
  let yearly = '';
  const ask = async (sub: Stripe.Subscription, price: Stripe.Price) =>
    ensureMeteredItem(
      {
        subscriptionId: sub.id,
        customerId: sub.customer as string,
        meterId: (await findMeter('ai_tokens', { stripe: rig.stripe })) as string,
        price,
        keep: false,
      },
      { stripe: rig.stripe },
    );
  beforeAll(async () => {
    yearly = await testPlan(rig, 'tiyear', { unitAmount: 12_000, interval: 'year' });
  }, 60_000);

  it('seats by the year: a metered price by the month is refused; one by the year is added, and the preview is of the year', async () => {
    const { call, sub } = await tenantOn(yearly);
    const before = await sub();
    expect(seatItem(before)?.price.recurring?.interval).toBe('year');
    const monthly = await priceOf('tiyear.month.ai', 'month');
    expect(await ask(before, monthly)).toBe('wrong_interval');
    expect(await sub()).toEqual(before);

    expect(await ask(before, metered)).toBe('added');
    const seat = seatItem(await sub()) as Stripe.SubscriptionItem;
    const preview = await call('billing.preview', { planKey: yearly, seats: 3 });
    expect(preview.data).toMatchObject({
      next: {
        amount: 36_000,
        currency: 'eur',
        at: new Date(seat.current_period_end * 1000).toISOString(),
      },
    });
  });

  it('a change to a plan of another interval is refused while a metered item stays behind', async () => {
    const { paid, call, sub } = await tenantOn('standard');
    const asked = { planKey: yearly, seats: 2 };
    // Without a metered item it can be had.
    expect((await call('billing.preview', asked)).status).toBe(200);
    const added = await ask(await sub(), await priceOf('timonth.ai', 'month'));
    expect(added).toBe('added');
    const before = await sub();
    for (const [procedure, input] of [
      ['billing.preview', asked],
      ['billing.change', { ...asked, prorationDate: Math.floor(Date.now() / 1000) }],
    ] as const) {
      const res = await call(procedure, input);
      expect(res.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'planKey', code: 'metered_interval' }] },
      });
    }
    expect(await sub()).toEqual(before);
    expect(await planKeyOf(paid.tenantId)).toBe('standard');
    // Seats, and a plan of the same interval, still can.
    expect((await call('billing.preview', { planKey: plus, seats: 3 })).status).toBe(200);
  });
});
