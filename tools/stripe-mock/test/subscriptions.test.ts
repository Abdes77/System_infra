// The stand-in's subscription change, preview, cancel and trial routes (T06BS05), and the events
// they send, through the product's own Stripe client.
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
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
const sent: Sent[] = [];
const DAY = 86_400;

beforeAll(async () => {
  mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string) => {
      sent.push(JSON.parse(payload) as Sent);
      return { status: 200 };
    },
  });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterAll(async () => {
  await mock.close();
});

const standardPrice = async () =>
  (await stripe.prices.list({ lookup_keys: ['standard'], limit: 1 })).data[0] as Stripe.Price;

/** A paid subscription of `seats` units of `priceId` (default: standard), trial days optional. */
async function subscribe(seats = 3, trialDays?: number, priceId?: string) {
  const price = priceId ?? (await standardPrice()).id;
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price, quantity: seats }],
    customer_email: 'owner@example.test',
    success_url: 'https://app.erp.test/done',
    subscription_data: trialDays === undefined ? {} : { trial_period_days: trialDays },
  });
  await mock.pay(session.id);
  const done = await stripe.checkout.sessions.retrieve(session.id);
  return { session: done, sub: await stripe.subscriptions.retrieve(done.subscription as string) };
}

const itemOf = (sub: Stripe.Subscription) => sub.items.data[0] as Stripe.SubscriptionItem;
const midpoint = (sub: Stripe.Subscription) => {
  const item = itemOf(sub);
  return (item.current_period_start + item.current_period_end) / 2;
};
const since = (n: number) => sent.slice(n);

async function control(path: string, body: unknown): Promise<Response> {
  return fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function refusal(call: Promise<unknown>) {
  const error = await call.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(stripe.errors.StripeError);
  return error as Stripe.errors.StripeError;
}

describe('POST /v1/subscriptions/:id', () => {
  it('replays a change with the same idempotency key and refuses the key for another one', async () => {
    const { sub } = await subscribe(2);
    const change = (quantity: number) =>
      stripe.subscriptions.update(
        sub.id,
        { items: [{ id: itemOf(sub).id, quantity }], proration_behavior: 'always_invoice' },
        { idempotencyKey: `change-${sub.id}` },
      );
    const n = sent.length;
    expect((await change(5)).lastResponse.headers['idempotent-replayed']).toBeUndefined();
    const events = since(n).length;
    const again = await change(5);
    expect(again.lastResponse.headers['idempotent-replayed']).toBe('true');
    expect(itemOf(again).quantity).toBe(5);
    const other = await refusal(change(6));
    expect([other.statusCode, other.type]).toEqual([400, 'StripeIdempotencyError']);
    expect(since(n)).toHaveLength(events);
    expect(itemOf(await stripe.subscriptions.retrieve(sub.id)).quantity).toBe(5);
  });

  it('an increase with always_invoice invoices the net proration at once', async () => {
    const { sub } = await subscribe(3);
    const item = itemOf(sub);
    const before = sent.length;
    const invoices = mock.state.invoices.size;
    const updated = await stripe.subscriptions.update(sub.id, {
      items: [{ id: item.id, price: item.price.id, quantity: 5 }],
      proration_behavior: 'always_invoice',
      proration_date: midpoint(sub),
    });
    expect(itemOf(updated).quantity).toBe(5);
    expect(mock.state.invoices.size).toBe(invoices + 1);
    const invoice = mock.state.invoices.get(updated.latest_invoice as string);
    // Half a period: -2250 for the unused 3 seats, +3750 for the remaining 5.
    expect(invoice.lines.data.map((l: { amount: number }) => l.amount)).toEqual([-2250, 3750]);
    expect(invoice).toMatchObject({
      amount_due: 1500,
      amount_paid: 1500,
      status: 'paid',
      billing_reason: 'subscription_update',
    });
    const events = since(before);
    expect(events.map((e) => e.type)).toEqual(['customer.subscription.updated', 'invoice.paid']);
    const previous = events[0]?.data.previous_attributes as {
      items: { data: { quantity: number }[] };
      latest_invoice: string;
    };
    expect(previous.items.data[0]?.quantity).toBe(3);
    expect(previous.latest_invoice).toBe(sub.latest_invoice);
    expect(events[1]?.data.object.id).toBe(invoice.id);
  });

  it('a decrease with create_prorations is a credit on the next invoice', async () => {
    const { sub, session } = await subscribe(3);
    const item = itemOf(sub);
    const before = sent.length;
    const invoices = mock.state.invoices.size;
    await stripe.subscriptions.update(sub.id, {
      items: [{ id: item.id, price: item.price.id, quantity: 2 }],
      proration_behavior: 'create_prorations',
      proration_date: midpoint(sub),
    });
    expect(mock.state.invoices.size).toBe(invoices);
    expect(since(before).map((e) => e.type)).toEqual(['customer.subscription.updated']);
    // The renewal: 2 × 1500 = 3000, less 2250 unused + 1500 remaining = 750 credit.
    const res = await control(`/mock/subscriptions/${sub.id}/invoice`, { outcome: 'paid' });
    const renewal = (await res.json()) as Stripe.Invoice;
    expect(renewal.amount_due).toBe(2250);
    expect(renewal.lines.data).toHaveLength(3);
    expect(session.customer).toBe(renewal.customer);
  });

  it('changes the price to one added through /mock/prices', async () => {
    const res = await control('/mock/prices', { lookup_key: 'plus-change', unit_amount: 2500 });
    expect(res.status).toBe(200);
    const plus = (await res.json()) as Stripe.Price;
    const { sub } = await subscribe(2);
    const updated = await stripe.subscriptions.update(sub.id, {
      items: [{ id: itemOf(sub).id, price: plus.id, quantity: 2 }],
      proration_behavior: 'always_invoice',
      proration_date: midpoint(sub),
    });
    expect(itemOf(updated).price).toMatchObject({ id: plus.id, lookup_key: 'plus-change' });
    const invoice = mock.state.invoices.get(updated.latest_invoice as string);
    expect(invoice.amount_due).toBe(1000); // (5000 - 3000) / 2
  });

  it('a credit of an at-once decrease is a balance that pays the next at-once increase', async () => {
    const { sub } = await subscribe(3);
    const item = itemOf(sub);
    const at = midpoint(sub);
    const change = (quantity: number) =>
      stripe.subscriptions.update(sub.id, {
        items: [{ id: item.id, price: item.price.id, quantity }],
        proration_behavior: 'always_invoice',
        proration_date: at,
      });
    // 3 -> 2 at half the period: -2250 unused + 1500 remaining = -750, a credit.
    const down = await change(2);
    const credit = mock.state.invoices.get(down.latest_invoice as string);
    expect(credit).toMatchObject({ total: -750, amount_due: 0, ending_balance: -750 });
    expect(
      (await stripe.customers.retrieve(sub.customer as string)) as Stripe.Customer,
    ).toMatchObject({ balance: -750 });
    // 2 -> 5: -1500 unused + 3750 remaining = 2250, of which the balance pays 750.
    const up = await change(5);
    const charge = mock.state.invoices.get(up.latest_invoice as string);
    expect(charge).toMatchObject({ total: 2250, amount_due: 1500, amount_paid: 1500 });
    expect(
      (await stripe.customers.retrieve(sub.customer as string)) as Stripe.Customer,
    ).toMatchObject({ balance: 0 });
  });

  it('refuses what Stripe refuses', async () => {
    const { sub } = await subscribe(1);
    const item = itemOf(sub);
    const bad = async (params: Stripe.SubscriptionUpdateParams, param: string) => {
      const error = await refusal(stripe.subscriptions.update(sub.id, params));
      expect(error.statusCode).toBe(400);
      expect(error.param).toBe(param);
    };
    await bad({ items: [{ id: 'si_other', quantity: 2 }] }, 'items[0][id]');
    await bad({ items: [{ id: item.id, price: 'price_nope' }] }, 'items[0][price]');
    await bad({ items: [{ id: item.id, quantity: 0 }] }, 'items[0][quantity]');
    await bad(
      { items: [{ id: item.id, quantity: 2 }], proration_date: item.current_period_end + DAY },
      'proration_date',
    );
    const missing = await refusal(stripe.subscriptions.update('sub_nope', { metadata: {} }));
    expect(missing).toMatchObject({ statusCode: 404, code: 'resource_missing' });
    await stripe.subscriptions.cancel(sub.id);
    const canceled = await refusal(
      stripe.subscriptions.update(sub.id, { items: [{ id: item.id, quantity: 2 }] }),
    );
    expect(canceled.statusCode).toBe(400);
  });
});

describe('POST /v1/invoices/create_preview', () => {
  it('previews the next invoice with the prorations, and the at-once invoice, saving neither', async () => {
    const { sub } = await subscribe(3);
    const item = itemOf(sub);
    const invoices = mock.state.invoices.size;
    const events = sent.length;
    const at = midpoint(sub);
    const next = await stripe.invoices.createPreview({
      customer: sub.customer as string,
      subscription: sub.id,
      subscription_details: {
        items: [{ id: item.id, price: item.price.id, quantity: 5 }],
        proration_behavior: 'create_prorations',
        proration_date: at,
      },
    });
    expect(next.lines.data.map((l) => l.amount)).toEqual([-2250, 3750, 7500]);
    expect(next.lines.data[2]?.period.start).toBe(item.current_period_end);
    expect(next).toMatchObject({ total: 9000, amount_due: 9000, currency: 'eur' });
    expect(next.id.startsWith('upcoming_')).toBe(true);
    const now = await stripe.invoices.createPreview({
      subscription: sub.id,
      subscription_details: {
        items: [{ id: item.id, quantity: 5 }],
        proration_behavior: 'always_invoice',
        proration_date: at,
      },
    });
    expect(now.lines.data.map((l) => l.amount)).toEqual([-2250, 3750]);
    expect(now.amount_due).toBe(1500);
    expect(mock.state.invoices.size).toBe(invoices);
    expect(sent.length).toBe(events);
    expect(itemOf(await stripe.subscriptions.retrieve(sub.id)).quantity).toBe(3);
    const other = await stripe.customers.create({ email: 'x@example.test' });
    const wrong = await refusal(
      stripe.invoices.createPreview({ customer: other.id, subscription: sub.id }),
    );
    expect(wrong).toMatchObject({ statusCode: 400, param: 'customer' });
  });
});

describe('a price with another interval', () => {
  const YEAR = 365 * DAY;
  let yearly: Stripe.Price;
  beforeAll(async () => {
    const res = await control('/mock/prices', {
      lookup_key: 'yearly-change',
      unit_amount: 12_000,
      interval: 'year',
    });
    yearly = (await res.json()) as Stripe.Price;
  });
  /** The same change as a preview and as an update, at half of the period. */
  async function toYear(
    mode: 'classic' | 'flexible',
    behavior: 'always_invoice' | 'create_prorations',
  ) {
    const { sub } = await subscribe(1);
    mock.state.subscriptions.get(sub.id).billing_mode = { type: mode };
    const items = [{ id: itemOf(sub).id, price: yearly.id, quantity: 1 }];
    const how = { items, proration_behavior: behavior, proration_date: midpoint(sub) };
    const preview = await stripe.invoices.createPreview({
      subscription: sub.id,
      subscription_details: how,
    });
    const invoices = mock.state.invoices.size;
    const updated = await stripe.subscriptions.update(sub.id, how);
    return { sub, preview, updated, invoiced: mock.state.invoices.size - invoices };
  }

  it('classic starts a new period now and invoices the whole of it, whatever the behaviour', async () => {
    for (const behavior of ['always_invoice', 'create_prorations'] as const) {
      const { preview, updated, invoiced } = await toYear('classic', behavior);
      expect(preview.lines.data.map((l) => l.amount)).toEqual([-750, 12_000]);
      expect(preview.lines.data[1]?.parent?.subscription_item_details?.proration).toBe(false);
      expect(invoiced).toBe(1);
      const item = itemOf(updated);
      expect(item.current_period_end - item.current_period_start).toBe(YEAR);
      expect(updated.billing_cycle_anchor).toBe(item.current_period_start);
      expect(mock.state.invoices.get(updated.latest_invoice as string).total).toBe(11_250);
    }
  });

  it('flexible keeps the billing date: only prorations, invoiced now or waiting', async () => {
    const { sub, preview, updated, invoiced } = await toYear('flexible', 'always_invoice');
    // The year counts from the billing date, 15 days before: 350 of its 365 days are left.
    const rest = Math.round(12_000 * (350 / 365));
    expect(preview.lines.data.map((l) => l.amount)).toEqual([-750, rest]);
    expect(invoiced).toBe(1);
    expect(updated.billing_cycle_anchor).toBe(sub.billing_cycle_anchor);
    expect(itemOf(updated).current_period_end).toBe(sub.billing_cycle_anchor + YEAR);

    const later = await toYear('flexible', 'create_prorations');
    expect(later.preview.lines.data.map((l) => l.amount)).toEqual([-750, rest, 12_000]);
    expect(later.preview.lines.data[2]?.period.start).toBe(later.sub.billing_cycle_anchor + YEAR);
    expect(later.invoiced).toBe(0);
    expect(mock.state.pending.get(later.sub.id)).toHaveLength(2);
  });
});

describe('DELETE /v1/subscriptions/:id', () => {
  it('cancels once, refuses a second cancel and an unknown id', async () => {
    const { sub } = await subscribe(2);
    const before = sent.length;
    const canceled = await stripe.subscriptions.cancel(sub.id);
    expect(canceled.status).toBe('canceled');
    expect(canceled.ended_at).toEqual(expect.any(Number));
    expect(since(before).map((e) => e.type)).toEqual(['customer.subscription.deleted']);
    const again = await refusal(stripe.subscriptions.cancel(sub.id));
    expect(again).toMatchObject({ statusCode: 400, type: 'StripeInvalidRequestError' });
    const unknown = await refusal(stripe.subscriptions.cancel('sub_nope'));
    expect(unknown).toMatchObject({ statusCode: 404, code: 'resource_missing' });
    expect(since(before)).toHaveLength(1);
  });
});

describe('trials', () => {
  it('a Checkout with trial days makes a trialing subscription with a zero first invoice', async () => {
    const before = sent.length;
    const { sub, session } = await subscribe(3, 14);
    expect(session.amount_total).toBe(0);
    // Stripe's status of a session whose payment waits for the trial's end.
    expect(session.payment_status).toBe('no_payment_required');
    expect(sub.status).toBe('trialing');
    expect(sub.trial_start).toEqual(expect.any(Number));
    expect(sub.trial_end).toBe((sub.trial_start as number) + 14 * DAY);
    expect(itemOf(sub).current_period_end).toBe(sub.trial_end);
    const first = mock.state.invoices.get(sub.latest_invoice as string);
    expect(first).toMatchObject({ amount_due: 0, amount_paid: 0, status: 'paid' });
    expect(since(before).map((e) => e.type)).toEqual([
      'customer.subscription.created',
      'invoice.paid',
      'checkout.session.completed',
    ]);
    expect((await subscribe(1)).session.payment_status).toBe('paid');
    const error = await refusal(
      stripe.checkout.sessions.create({
        mode: 'subscription',
        line_items: [{ price: (await standardPrice()).id, quantity: 1 }],
        success_url: 'https://app.erp.test/done',
        subscription_data: { trial_period_days: 0 },
      }),
    );
    expect(error.param).toBe('subscription_data[trial_period_days]');
  });

  it('trial-end "paid" makes it active with invoice.paid and an update', async () => {
    const { sub } = await subscribe(3, 7);
    const before = sent.length;
    const res = await control(`/mock/subscriptions/${sub.id}/trial-end`, { outcome: 'paid' });
    expect(res.status).toBe(200);
    const { subscription, invoice } = (await res.json()) as {
      subscription: Stripe.Subscription;
      invoice: Stripe.Invoice;
    };
    expect(subscription.status).toBe('active');
    expect(invoice).toMatchObject({ amount_due: 4500, amount_paid: 4500 });
    const events = since(before);
    expect(events.map((e) => e.type)).toEqual(['invoice.paid', 'customer.subscription.updated']);
    expect(events[1]?.data.previous_attributes).toMatchObject({ status: 'trialing' });
    const again = await control(`/mock/subscriptions/${sub.id}/trial-end`, { outcome: 'paid' });
    expect(again.status).toBe(400);
  });

  it('trial-end "failed" makes it past due with invoice.payment_failed and an update', async () => {
    const { sub } = await subscribe(2, 7);
    const before = sent.length;
    const res = await control(`/mock/subscriptions/${sub.id}/trial-end`, { outcome: 'failed' });
    const { subscription, invoice } = (await res.json()) as {
      subscription: Stripe.Subscription;
      invoice: Stripe.Invoice;
    };
    expect(subscription.status).toBe('past_due');
    expect(invoice).toMatchObject({ amount_due: 3000, amount_paid: 0 });
    expect(since(before).map((e) => e.type)).toEqual([
      'invoice.payment_failed',
      'customer.subscription.updated',
    ]);
  });
});

describe('POST /mock/prices', () => {
  it('adds a price found by lookup key, and refuses a taken key', async () => {
    const res = await control('/mock/prices', {
      lookup_key: 'yearly-x',
      unit_amount: 12000,
      interval: 'year',
    });
    const price = (await res.json()) as Stripe.Price;
    expect(price).toMatchObject({ lookup_key: 'yearly-x', unit_amount: 12000, currency: 'eur' });
    expect(price.recurring?.interval).toBe('year');
    const found = await stripe.prices.list({ lookup_keys: ['yearly-x'], active: true, limit: 1 });
    expect(found.data[0]?.id).toBe(price.id);
    const taken = await control('/mock/prices', { lookup_key: 'standard', unit_amount: 1 });
    expect(taken.status).toBe(400);
  });
});

describe('GET /v1/subscriptions', () => {
  it("lists a customer's subscriptions newest first, canceled ones only when asked", async () => {
    const first = await subscribe(2);
    const customer = first.session.customer as string;
    // A second subscription of the same customer: a Checkout made for it.
    const price = (await standardPrice()).id;
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price, quantity: 1 }],
      customer,
      success_url: 'https://app.erp.test/done',
    });
    await mock.pay(session.id);
    const second = (await stripe.checkout.sessions.retrieve(session.id)).subscription as string;
    const listed = await stripe.subscriptions.list({ customer });
    expect(listed.data.map((s) => s.id)).toEqual([second, first.sub.id]);
    expect(listed.data.every((s) => s.customer === customer)).toBe(true);

    await stripe.subscriptions.cancel(first.sub.id);
    expect((await stripe.subscriptions.list({ customer })).data.map((s) => s.id)).toEqual([second]);
    const all = await stripe.subscriptions.list({ customer, status: 'all' });
    expect(all.data.map((s) => s.id)).toEqual([second, first.sub.id]);
    const canceled = await stripe.subscriptions.list({ customer, status: 'canceled' });
    expect(canceled.data.map((s) => s.id)).toEqual([first.sub.id]);
    expect((await stripe.subscriptions.list({ customer, limit: 1 })).has_more).toBe(false);

    const unknown = await refusal(stripe.subscriptions.list({ customer: 'cus_unknown' }));
    expect(unknown.code).toBe('resource_missing');
  });
});

describe('an invoice that failed', () => {
  it('stays open when a later renewal is paid, and its own payment makes the subscription active', async () => {
    const { sub } = await subscribe(2);
    const renewal = async (outcome: 'failed' | 'paid') =>
      (await (
        await control(`/mock/subscriptions/${sub.id}/invoice`, { outcome })
      ).json()) as Stripe.Invoice;
    const statusOf = async (id: string) => (await stripe.invoices.retrieve(id)).status;
    const older = await renewal('failed');
    const newer = await renewal('failed');
    expect((await stripe.subscriptions.retrieve(sub.id)).status).toBe('past_due');

    // An older one is paid: the status follows the most recent invoice, which is still open.
    const before = sent.length;
    expect((await control(`/mock/invoices/${older.id}/pay`, {})).status).toBe(200);
    expect(since(before).map((e) => e.type)).toEqual(['invoice.paid']);
    expect(await statusOf(older.id)).toBe('paid');
    expect((await stripe.subscriptions.retrieve(sub.id)).status).toBe('past_due');

    // A paid renewal pays its own invoice only: the one that failed before it stays open.
    await renewal('paid');
    expect((await stripe.subscriptions.retrieve(sub.id)).status).toBe('active');
    expect(await statusOf(newer.id)).toBe('open');
    const open = await stripe.invoices.list({ subscription: sub.id, status: 'open' });
    expect(open.data.map((invoice) => invoice.id)).toEqual([newer.id]);

    // The most recent one fails and is paid then: the subscription is active again.
    const last = await renewal('failed');
    const from = sent.length;
    expect((await control(`/mock/invoices/${last.id}/pay`, {})).status).toBe(200);
    expect(since(from).map((e) => e.type)).toEqual([
      'invoice.paid',
      'customer.subscription.updated',
    ]);
    expect((await stripe.subscriptions.retrieve(sub.id)).status).toBe('active');
    // An invoice that is not open cannot be paid, an unknown one is not found.
    expect((await control(`/mock/invoices/${last.id}/pay`, {})).status).toBe(400);
    expect((await control('/mock/invoices/in_unknown/pay', {})).status).toBe(404);
  });
});

describe('an invoice that nobody pays', () => {
  const statusOf = async (id: string) => (await stripe.subscriptions.retrieve(id)).status;

  it('void: only an open or uncollectible one, for good; the invoice before it decides the status', async () => {
    const { sub } = await subscribe(2);
    const failed = await mock.renew(sub.id, 'failed');
    expect(await statusOf(sub.id)).toBe('past_due');
    const from = sent.length;
    expect((await control(`/mock/invoices/${failed.id}/void`, {})).status).toBe(200);
    expect(since(from).map((e) => e.type)).toEqual([
      'invoice.voided',
      'customer.subscription.updated',
    ]);
    expect(since(from)[0]?.data.object).toMatchObject({ id: failed.id, status: 'void' });
    expect(await statusOf(sub.id)).toBe('active');
    for (const next of ['void', 'pay', 'uncollectible']) {
      expect((await control(`/mock/invoices/${failed.id}/${next}`, {})).status, next).toBe(400);
    }
  });

  it('uncollectible with its reason: forgiven by hand settles, a write-off by Stripe leaves the status', async () => {
    const { sub } = await subscribe(2);
    const failed = await mock.renew(sub.id, 'failed');
    const off = await control(`/mock/invoices/${failed.id}/uncollectible`, {
      reason: 'max_payment_attempts',
    });
    expect(off.status).toBe(200);
    expect(sent.at(-1)?.type).toBe('invoice.marked_uncollectible');
    const read = await stripe.invoices.retrieve(failed.id);
    expect(read.status).toBe('uncollectible');
    expect(read.status_details?.uncollectible?.reason).toBe('max_payment_attempts');
    expect(await statusOf(sub.id)).toBe('past_due');
    // It can still be paid.
    expect((await control(`/mock/invoices/${failed.id}/pay`, {})).status).toBe(200);
    expect(await statusOf(sub.id)).toBe('active');

    const second = await mock.renew(sub.id, 'failed');
    expect(
      (await control(`/mock/invoices/${second.id}/uncollectible`, { reason: 'bored' })).status,
    ).toBe(400);
    expect((await control(`/mock/invoices/${second.id}/uncollectible`, {})).status).toBe(200);
    const forgiven = await stripe.invoices.retrieve(second.id);
    expect(forgiven.status_details?.uncollectible?.reason).toBe('user_forgiven');
    expect(await statusOf(sub.id)).toBe('active');
  });

  it('a declined first payment: `incomplete` with an open, attempted invoice, then expired and void', async () => {
    const session = async () =>
      stripe.checkout.sessions.create({
        mode: 'subscription',
        line_items: [{ price: (await standardPrice()).id, quantity: 2 }],
        customer_email: 'owner@example.test',
        success_url: 'https://app.erp.test/done',
      });
    const left = await session();
    let from = sent.length;
    expect((await control(`/mock/sessions/${left.id}/decline`, {})).status).toBe(200);
    expect(since(from).map((e) => e.type)).toEqual([
      'customer.subscription.created',
      'invoice.payment_failed',
    ]);
    const invoice = since(from)[1]?.data.object as unknown as Stripe.Invoice;
    expect(invoice).toMatchObject({ status: 'open', attempted: true });
    const id = invoice.parent?.subscription_details?.subscription as string;
    expect(await statusOf(id)).toBe('incomplete');
    // The session is over: paying it would make a second subscription.
    await expect(mock.pay(left.id)).rejects.toMatchObject({ status: 400 });

    from = sent.length;
    expect((await control(`/mock/subscriptions/${id}/expire`, {})).status).toBe(200);
    expect(since(from).map((e) => e.type)).toEqual([
      'customer.subscription.updated',
      'invoice.voided',
    ]);
    expect(await statusOf(id)).toBe('incomplete_expired');
    expect((await stripe.invoices.retrieve(invoice.id as string)).status).toBe('void');
    expect((await control(`/mock/subscriptions/${id}/expire`, {})).status).toBe(400);

    // Paid within the 23 hours instead: active.
    const other = await mock.decline((await session()).id);
    await mock.payInvoice(other.invoice.id);
    expect(await statusOf(other.subscription.id)).toBe('active');
  });
});
