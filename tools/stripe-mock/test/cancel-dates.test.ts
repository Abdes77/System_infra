// The end of a subscription at the stand-in (TUI26S02a), through the product's own Stripe client: set to
// the end of the period or to a day of its own, taken back, come; and the list by pages.
import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
import { startStripeMock } from '../server.mjs';

type Mock = Awaited<ReturnType<typeof startStripeMock>>;

let mock: Mock;
let stripe: Stripe;
/** The events sent since the test began. */
let sent: Stripe.Event[] = [];

beforeAll(async () => {
  mock = await startStripeMock({
    port: 0,
    deliver: async (body: string) => {
      sent.push(JSON.parse(body) as Stripe.Event);
      return { status: 200 };
    },
  });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterAll(async () => {
  await mock.close();
});
beforeEach(() => {
  sent = [];
});

async function subscribe(): Promise<string> {
  const price = (await stripe.prices.list({ lookup_keys: ['standard'], limit: 1 })).data[0];
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: price?.id, quantity: 1 }],
    customer_email: 'owner@example.test',
    success_url: 'https://app.erp.test/done',
  });
  await mock.pay(session.id);
  sent = [];
  const paid = await stripe.checkout.sessions.retrieve(session.id);
  return paid.subscription as string;
}
const at = (id: string) => stripe.subscriptions.retrieve(id);
const periodEnd = (sub: Stripe.Subscription) => sub.items.data[0]?.current_period_end as number;
const seconds = (days: number) => Math.floor(Date.now() / 1000) + days * 86_400;
const periodEnds = (id: string) =>
  fetch(`${mock.url}/mock/subscriptions/${id}/period-end`, { method: 'POST' });

describe('the day a subscription is cancelled to', () => {
  it('the end of the period: named, told by an event, and taken back whole', async () => {
    const id = await subscribe();
    const before = await at(id);
    const set = await stripe.subscriptions.update(id, { cancel_at_period_end: true });
    expect(set).toMatchObject({
      status: 'active',
      cancel_at_period_end: true,
      cancel_at: periodEnd(before),
      canceled_at: expect.any(Number),
      ended_at: null,
    });
    expect(sent.map((e) => e.type)).toEqual(['customer.subscription.updated']);
    expect(sent[0]?.data.previous_attributes).toMatchObject({
      cancel_at: null,
      cancel_at_period_end: false,
      canceled_at: null,
    });
    // The other parameter takes nothing back that it did not set.
    await stripe.subscriptions.update(id, { cancel_at: '' });
    expect(await at(id)).toMatchObject({ cancel_at_period_end: true });
    await stripe.subscriptions.update(id, { cancel_at_period_end: false });
    expect(await at(id)).toEqual(before);
  });

  it('a day of its own: moved, a period shortened to it, and whole again once it is taken back', async () => {
    const id = await subscribe();
    const before = await at(id);
    // Read once: the clock may turn to the next second between the request and the comparison.
    const late = seconds(80);
    await stripe.subscriptions.update(id, { cancel_at: late });
    expect(await at(id)).toMatchObject({ cancel_at_period_end: false, cancel_at: late });
    expect(periodEnd(await at(id))).toBe(periodEnd(before));
    const day = seconds(5);
    await stripe.subscriptions.update(id, { cancel_at: day });
    expect(await at(id)).toMatchObject({ cancel_at: day });
    expect(periodEnd(await at(id))).toBe(day);
    await stripe.subscriptions.update(id, { cancel_at: '' });
    expect(await at(id)).toEqual(before);
    await stripe.subscriptions.update(id, { cancel_at: 'min_period_end' });
    expect(await at(id)).toMatchObject({ cancel_at: periodEnd(before) });
  });

  it('the period a renewal starts ends on that day, too', async () => {
    const id = await subscribe();
    // Ten days into its period: a renewal starts the next one now.
    const item = mock.state.subscriptions.get(id)?.items.data[0];
    if (!item) throw new Error('no item');
    item.current_period_start -= 10 * 86_400;
    item.current_period_end -= 10 * 86_400;
    const day = item.current_period_end + 3 * 86_400;
    await stripe.subscriptions.update(id, { cancel_at: day });
    await mock.renew(id, 'paid');
    expect(periodEnd(await at(id))).toBe(day);
  });

  it('refuses a day that is over, what is no boolean, and both at once', async () => {
    const id = await subscribe();
    const wrong = [
      { cancel_at: seconds(-1) },
      { cancel_at_period_end: 'soon' as unknown as boolean },
      { cancel_at: seconds(5), cancel_at_period_end: true },
    ];
    for (const params of wrong) {
      await expect(stripe.subscriptions.update(id, params)).rejects.toMatchObject({
        statusCode: 400,
      });
    }
    expect(sent).toEqual([]);
  });
});

describe('POST /mock/subscriptions/:id/period-end', () => {
  it.each([
    ['to the end of its period', { cancel_at_period_end: true }],
    ['to a day of its own', { cancel_at: 'max_period_end' as const }],
  ])('set %s: over now, with the event', async (_, params) => {
    const id = await subscribe();
    const set = await stripe.subscriptions.update(id, params);
    sent = [];
    expect((await periodEnds(id)).status).toBe(200);
    const over = await at(id);
    expect(over).toMatchObject({ status: 'canceled', canceled_at: set.canceled_at });
    expect(over.ended_at).toBeLessThanOrEqual(seconds(0));
    expect([over.cancel_at, periodEnd(over)]).toEqual([over.ended_at, over.ended_at]);
    expect(sent.map((e) => e.type)).toEqual(['customer.subscription.deleted']);
    // It is over: not a second time.
    expect((await periodEnds(id)).status).toBe(400);
  });

  it('refuses one that is not set to end', async () => {
    const id = await subscribe();
    expect((await periodEnds(id)).status).toBe(400);
    expect(await at(id)).toMatchObject({ status: 'active' });
    expect(sent).toEqual([]);
  });
});

describe('POST /mock/subscriptions/:id/last-day', () => {
  const lastDay = (id: string, left: unknown) =>
    fetch(`${mock.url}/mock/subscriptions/${id}/last-day`, {
      method: 'POST',
      body: JSON.stringify({ seconds: left }),
    });

  it('moves the period and its end back whole, told by an event; it runs on until the end comes', async () => {
    const id = await subscribe();
    const set = await stripe.subscriptions.update(id, { cancel_at_period_end: true });
    sent = [];
    const about = Math.floor(Date.now() / 1000) + 3600;
    expect((await lastDay(id, 3600)).status).toBe(200);
    const now = await at(id);
    expect(now).toMatchObject({ status: 'active', ended_at: null, canceled_at: set.canceled_at });
    expect(periodEnd(now)).toBeGreaterThanOrEqual(about);
    expect(periodEnd(now)).toBeLessThan(about + 30);
    expect(now.cancel_at).toBe(periodEnd(now));
    const length = (sub: Stripe.Subscription) =>
      periodEnd(sub) - (sub.items.data[0]?.current_period_start as number);
    expect(length(now)).toBe(length(set));
    expect(sent.map((e) => e.type)).toEqual(['customer.subscription.updated']);
    expect(sent[0]?.data.previous_attributes).toMatchObject({ cancel_at: set.cancel_at });
    expect((await periodEnds(id)).status).toBe(200);
    expect(await at(id)).toMatchObject({ status: 'canceled' });
  });

  it('refuses what is no time to come, more than is left, and one that is over', async () => {
    const id = await subscribe();
    for (const left of [0, 1.5, 'soon', 400 * 86_400]) {
      expect((await lastDay(id, left)).status).toBe(400);
    }
    await mock.cancel(id);
    sent = [];
    expect((await lastDay(id, 60)).status).toBe(400);
    expect(sent).toEqual([]);
  });
});

it('told so, it refuses a day for an `unpaid` one, and only that', async () => {
  const refuse = (value: unknown) =>
    fetch(`${mock.url}/mock/unpaid-end`, {
      method: 'POST',
      body: JSON.stringify({ refuse: value }),
    });
  const id = await subscribe();
  const running = await subscribe();
  Object.assign(mock.state.subscriptions.get(id) ?? {}, { status: 'unpaid' });
  const day = seconds(40);
  await stripe.subscriptions.update(id, { cancel_at: day });
  expect((await refuse('yes')).status).toBe(400);
  expect((await refuse(true)).status).toBe(200);
  await expect(stripe.subscriptions.update(id, { cancel_at: day + 1 })).rejects.toMatchObject({
    statusCode: 400,
    rawType: 'invalid_request_error',
    param: 'cancel_at',
  });
  expect(await at(id)).toMatchObject({ status: 'unpaid', cancel_at: day });
  expect(await stripe.subscriptions.update(id, { cancel_at: '' })).toMatchObject({
    cancel_at: null,
  });
  await stripe.subscriptions.update(running, { cancel_at: day });
  expect((await refuse(false)).status).toBe(200);
  expect(await stripe.subscriptions.update(id, { cancel_at: day })).toMatchObject({
    cancel_at: day,
  });
});

it('the list goes on after an id, page by page, to its end', async () => {
  const made = [await subscribe(), await subscribe(), await subscribe()];
  const ids: string[] = [];
  let more = true;
  while (more) {
    const after = ids.at(-1);
    const page = await stripe.subscriptions.list({
      limit: 2,
      ...(after ? { starting_after: after } : {}),
    });
    expect(page.data.length).toBeLessThanOrEqual(2);
    ids.push(...page.data.map((s) => s.id));
    more = page.has_more;
  }
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(expect.arrayContaining(made));
  await expect(
    stripe.subscriptions.list({ limit: 2, starting_after: 'sub_gone' }),
  ).rejects.toMatchObject({ code: 'resource_missing' });
});
