// A subscription with a seat item and a metered item at the stand-in (T06DS01b), with the metered
// item last and first: the item routes and their events, and that a seat change, the portal page, a
// renewal, a trial's end and a plan change touch and price the seat item only.
import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { createStripeClient, seatItem } from '../../../packages/server/src/billing/index.ts';
import { startStripeMock } from '../server.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Mock = Awaited<ReturnType<typeof startStripeMock>>;
interface Sent {
  type: string;
  data: { object: Record<string, unknown>; previous_attributes?: Record<string, unknown> };
}

let mock: Mock;
let stripe: Stripe;
let metered: Stripe.Price;
let meteredToo: Stripe.Price;
let plus: Stripe.Price;
const sent: Sent[] = [];
const DAY = 86_400;

async function control(path: string, body: unknown): Promise<Response> {
  return fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function addPrice(input: Record<string, unknown>): Promise<Stripe.Price> {
  const res = await control('/mock/prices', input);
  expect(res.status).toBe(200);
  return (await res.json()) as Stripe.Price;
}

beforeAll(async () => {
  mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string) => {
      sent.push(JSON.parse(payload) as Sent);
      return { status: 200 };
    },
  });
  stripe = createStripeClient({ mockUrl: mock.url });
  // A price of its own per unit of use, so that a wrong item would show in every amount.
  metered = await addPrice({ lookup_key: 'standard.ai', unit_amount: 7, usage_type: 'metered' });
  meteredToo = await addPrice({ lookup_key: 'plus.ai', unit_amount: 5, usage_type: 'metered' });
  plus = await addPrice({ lookup_key: 'plus', unit_amount: 2500 });
});
afterAll(async () => {
  await mock.close();
});

/** A paid subscription of `seats` seats at 1500, trial days optional. */
async function subscribe(seats: number, trialDays?: number): Promise<Stripe.Subscription> {
  const price = (await stripe.prices.list({ lookup_keys: ['standard'], limit: 1 })).data[0];
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: price?.id as string, quantity: seats }],
    customer_email: 'owner@example.test',
    success_url: 'https://app.erp.test/done',
    subscription_data: trialDays === undefined ? {} : { trial_period_days: trialDays },
  });
  await mock.pay(session.id);
  const done = await stripe.checkout.sessions.retrieve(session.id);
  return stripe.subscriptions.retrieve(done.subscription as string);
}

const seatOf = (sub: Stripe.Subscription) => seatItem(sub) as Stripe.SubscriptionItem;
const meteredOf = (sub: Stripe.Subscription) =>
  sub.items.data.find(
    (i) => i.price.recurring?.usage_type === 'metered',
  ) as Stripe.SubscriptionItem;
const midpoint = (sub: Stripe.Subscription) =>
  (seatOf(sub).current_period_start + seatOf(sub).current_period_end) / 2;
const amounts = (invoice: Stripe.Invoice) => invoice.lines.data.map((l) => l.amount);
const itemsOfLines = (invoice: Stripe.Invoice) =>
  invoice.lines.data.map((l) => l.parent?.subscription_item_details?.subscription_item);

/** Puts the subscription's period `days` back at the stand-in, as if that time had passed. */
function age(subId: string, days: number): void {
  for (const item of mock.state.subscriptions.get(subId).items.data) {
    item.current_period_start -= days * DAY;
    item.current_period_end -= days * DAY;
  }
}

async function refusal(call: Promise<unknown>) {
  const error = await call.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(stripe.errors.StripeError);
  return error as Stripe.errors.StripeError;
}

describe.each([
  { place: 'last', first: 'old', seatAt: 0 },
  { place: 'first', first: 'new', seatAt: 1 },
])('the metered item $place', ({ first, seatAt }) => {
  beforeEach(async () => {
    expect((await control('/mock/subscription-items/order', { first })).status).toBe(200);
  });

  /** A subscription with both items, in this case's order. */
  async function both(seats = 3, trialDays?: number): Promise<Stripe.Subscription> {
    const made = await subscribe(seats, trialDays);
    await stripe.subscriptionItems.create({ subscription: made.id, price: metered.id });
    const sub = await stripe.subscriptions.retrieve(made.id);
    expect(sub.items.data).toHaveLength(2);
    expect(sub.items.data[seatAt]?.id).toBe(seatOf(made).id);
    return sub;
  }

  it('POST /v1/subscription_items adds it without a quantity and sends the update', async () => {
    const made = await subscribe(3);
    const before = sent.length;
    const invoices = mock.state.invoices.size;
    const item = await stripe.subscriptionItems.create({
      subscription: made.id,
      price: metered.id,
    });
    expect(item).toMatchObject({
      object: 'subscription_item',
      subscription: made.id,
      price: { id: metered.id, recurring: { usage_type: 'metered' } },
      current_period_start: seatOf(made).current_period_start,
      current_period_end: seatOf(made).current_period_end,
    });
    expect(item).not.toHaveProperty('quantity');
    const sub = await stripe.subscriptions.retrieve(made.id);
    expect(sub.items.data[1 - seatAt]).toEqual(JSON.parse(JSON.stringify(item)));
    expect(seatOf(sub)).toEqual(seatOf(made));
    const events = sent.slice(before);
    expect(events.map((e) => e.type)).toEqual(['customer.subscription.updated']);
    expect(events[0]?.data.object).toMatchObject({ id: made.id, items: { data: sub.items.data } });
    const previous = events[0]?.data.previous_attributes as Pick<Stripe.Subscription, 'items'>;
    expect(previous.items.data.map((i) => i.id)).toEqual([seatOf(made).id]);
    expect(mock.state.invoices.size).toBe(invoices);
  });

  it('POST /v1/subscription_items/:id swaps its price in place, prorating nothing', async () => {
    const sub = await both();
    const before = sent.length;
    const invoices = mock.state.invoices.size;
    const swapped = await stripe.subscriptionItems.update(meteredOf(sub).id, {
      price: meteredToo.id,
      proration_behavior: 'create_prorations',
    });
    expect(swapped).toMatchObject({ id: meteredOf(sub).id, price: { id: meteredToo.id } });
    expect(swapped).not.toHaveProperty('quantity');
    const after = await stripe.subscriptions.retrieve(sub.id);
    expect(after.items.data).toHaveLength(2);
    expect(seatOf(after)).toEqual(seatOf(sub));
    const events = sent.slice(before);
    expect(events.map((e) => e.type)).toEqual(['customer.subscription.updated']);
    const previous = events[0]?.data.previous_attributes as Pick<Stripe.Subscription, 'items'>;
    expect(previous.items.data).toEqual(sub.items.data);
    expect(mock.state.invoices.size).toBe(invoices);
    expect(mock.state.pending.has(sub.id)).toBe(false);
  });

  it('a seat change and the portal page read and write the seat item', async () => {
    const sub = await both(3);
    const res = await control(`/mock/subscriptions/${sub.id}/quantity`, { quantity: 4 });
    const changed = (await res.json()) as Stripe.Subscription;
    expect(seatOf(changed).quantity).toBe(4);
    expect(meteredOf(changed)).toEqual(meteredOf(sub));

    const portal = await stripe.billingPortal.sessions.create({ customer: sub.customer as string });
    const page = `${mock.url}/portal/${portal.id}`;
    const html = await (await fetch(page)).text();
    expect(html).toContain('Subscription: active, 4 seats');
    expect(html).toContain('value="4"');
    await fetch(`${page}/seats`, {
      method: 'POST',
      body: new URLSearchParams({ quantity: '6' }),
      redirect: 'manual',
    });
    const after = await stripe.subscriptions.retrieve(sub.id);
    expect(seatOf(after).quantity).toBe(6);
    expect(meteredOf(after)).toEqual(meteredOf(sub));
  });

  it.each(['paid', 'failed'])(
    'a renewal (%s) bills the seats and moves both periods',
    async (outcome) => {
      const sub = await both(3);
      age(sub.id, 30);
      const old = await stripe.subscriptions.retrieve(sub.id);
      const res = await control(`/mock/subscriptions/${sub.id}/invoice`, { outcome });
      const invoice = (await res.json()) as Stripe.Invoice;
      expect(invoice.amount_due).toBe(4500);
      expect(amounts(invoice)).toEqual([4500]);
      expect(itemsOfLines(invoice)).toEqual([seatOf(sub).id]);
      const after = await stripe.subscriptions.retrieve(sub.id);
      for (const [i, item] of after.items.data.entries()) {
        const was = old.items.data[i] as Stripe.SubscriptionItem;
        expect(item.current_period_start).toBeGreaterThanOrEqual(was.current_period_end);
        expect(item.current_period_end).toBe(item.current_period_start + 30 * DAY);
      }
      expect(invoice.lines.data[0]?.period).toEqual({
        start: seatOf(after).current_period_start,
        end: seatOf(after).current_period_end,
      });
      if (outcome === 'failed') {
        // The next attempt is for the same period.
        age(sub.id, 3);
        const due = await stripe.subscriptions.retrieve(sub.id);
        await control(`/mock/subscriptions/${sub.id}/invoice`, { outcome: 'paid' });
        const paid = await stripe.subscriptions.retrieve(sub.id);
        expect(paid.status).toBe('active');
        expect(paid.items).toEqual(due.items);
      }
    },
  );

  it("a trial's end bills the seats and moves both periods", async () => {
    const trial = await both(3, 7);
    expect(meteredOf(trial).current_period_end).toBe(trial.trial_end);
    const res = await control(`/mock/subscriptions/${trial.id}/trial-end`, { outcome: 'paid' });
    const { subscription, invoice } = (await res.json()) as {
      subscription: Stripe.Subscription;
      invoice: Stripe.Invoice;
    };
    expect(invoice).toMatchObject({ amount_due: 4500, amount_paid: 4500 });
    expect(itemsOfLines(invoice)).toEqual([seatOf(trial).id]);
    for (const item of subscription.items.data) {
      expect(item.current_period_start).toBe(subscription.trial_end);
      expect(item.current_period_end).toBe((subscription.trial_end as number) + 30 * DAY);
    }
  });

  it('a plan change and its preview price the seat item only', async () => {
    const sub = await both(2);
    const change = {
      items: [{ id: seatOf(sub).id, price: plus.id, quantity: 2 }],
      proration_date: midpoint(sub),
    };
    const next = await stripe.invoices.createPreview({
      subscription: sub.id,
      subscription_details: { ...change, proration_behavior: 'create_prorations' },
    });
    // Half a period: -1500 unused of 2 × 1500, +2500 remaining of 2 × 2500, then 2 × 2500.
    expect(amounts(next)).toEqual([-1500, 2500, 5000]);
    expect(next.currency).toBe('eur');
    expect(next.lines.data[2]?.period.start).toBe(seatOf(sub).current_period_end);
    const updated = await stripe.subscriptions.update(sub.id, {
      ...change,
      proration_behavior: 'always_invoice',
    });
    expect(seatOf(updated)).toMatchObject({ quantity: 2, price: { lookup_key: 'plus' } });
    expect(meteredOf(updated)).toEqual(meteredOf(sub));
    expect(amounts(mock.state.invoices.get(updated.latest_invoice as string))).toEqual([
      -1500, 2500,
    ]);
    // A change that names the metered item leaves the seats, and the next invoice is theirs.
    const other = await stripe.invoices.createPreview({
      subscription: sub.id,
      subscription_details: { items: [{ id: meteredOf(sub).id, price: meteredToo.id }] },
    });
    expect(amounts(other)).toEqual([5000]);
  });

  it('refuses what an item cannot take, sending nothing', async () => {
    const sub = await both(2);
    const before = sent.length;
    const bad = async (call: Promise<unknown>, param: string, statusCode = 400) =>
      expect(await refusal(call)).toMatchObject({ statusCode, param });
    const items = stripe.subscriptionItems;
    await bad(items.create({ subscription: sub.id }), 'price');
    await bad(items.create({ subscription: sub.id, price: 'price_nope' }), 'price');
    await bad(items.create({ subscription: sub.id, price: plus.id }), 'price');
    await bad(items.create({ subscription: sub.id, price: metered.id, quantity: 1 }), 'quantity');
    await bad(items.create({ subscription: 'sub_nope', price: metered.id }), 'subscription', 404);
    await bad(items.update('si_nope', { price: metered.id }), 'id', 404);
    await bad(items.update(meteredOf(sub).id, { price: plus.id }), 'price');
    await bad(items.update(meteredOf(sub).id, { quantity: 2 }), 'quantity');
    await bad(items.update(seatOf(sub).id, { price: metered.id }), 'price');
    expect((await stripe.subscriptions.retrieve(sub.id)).items).toEqual(sub.items);
    expect(sent.length).toBe(before);
    await stripe.subscriptions.cancel(sub.id);
    await bad(items.create({ subscription: sub.id, price: metered.id }), 'subscription');
  });
});

describe('the item controls', () => {
  it('accepts a second item of one price, as Stripe does', async () => {
    const sub = await subscribe(1);
    const one = await stripe.subscriptionItems.create({ subscription: sub.id, price: metered.id });
    const two = await stripe.subscriptionItems.create({ subscription: sub.id, price: metered.id });
    expect(two.id).not.toBe(one.id);
    expect((await stripe.subscriptions.retrieve(sub.id)).items.data).toHaveLength(3);
  });

  it('changes a seat item asked of the item itself; a new price alone sets one seat', async () => {
    const sub = await subscribe(3);
    const more = await stripe.subscriptionItems.update(seatOf(sub).id, { quantity: 5 });
    expect(more).toMatchObject({ quantity: 5, price: { lookup_key: 'standard' } });
    const priced = await stripe.subscriptionItems.update(seatOf(sub).id, { price: plus.id });
    expect(priced).toMatchObject({ quantity: 1, price: { lookup_key: 'plus' } });
  });

  it('refuses an unknown order, an unknown usage type and a metered price in Checkout', async () => {
    expect((await control('/mock/subscription-items/order', { first: 'x' })).status).toBe(400);
    const input = { lookup_key: 'bad.ai', unit_amount: 1, usage_type: 'other' };
    expect((await control('/mock/prices', input)).status).toBe(400);
    const error = await refusal(
      stripe.checkout.sessions.create({
        mode: 'subscription',
        line_items: [{ price: metered.id }],
        success_url: 'https://app.erp.test/done',
      }),
    );
    expect(error.param).toBe('line_items[0][price]');
  });
});
