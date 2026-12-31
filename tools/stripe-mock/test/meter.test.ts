// The stand-in's meter (T06DS01c): what it refuses, what it takes and never counts, how long an
// identifier counts, the failures a test can order, and what GET /mock/meter-events tells.
import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
import { startStripeMock } from '../server.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY = 86_400;
type Fields = Record<string, string>;

let mock: Awaited<ReturnType<typeof startStripeMock>>;
let stripe: Stripe;
let meter: Stripe.Billing.Meter;
let cus = '';

beforeAll(async () => {
  mock = await startStripeMock({ port: 0 });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterAll(async () => {
  await mock.close();
});

const seconds = () => Math.floor(Date.now() / 1000);

async function control(path: string, body: unknown = {}) {
  const res = await fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

/** A meter event as form fields, so that a test can leave one out. */
async function send(fields: Fields) {
  const res = await fetch(`${mock.url}/v1/billing/meter_events`, {
    method: 'POST',
    headers: { authorization: 'Bearer sk_test_meter' },
    body: new URLSearchParams(fields),
  });
  return { status: res.status, body: await res.json() };
}

const fieldsOf = (over: Fields = {}): Fields => ({
  event_name: 'ai_tokens',
  'payload[stripe_customer_id]': cus,
  'payload[value]': '5',
  ...over,
});
const without = (name: string): Fields => {
  const { [name]: _, ...rest } = fieldsOf();
  return rest;
};

async function sum(): Promise<number> {
  const minute = Math.floor(seconds() / 60) * 60;
  const { data } = await stripe.billing.meters.listEventSummaries(meter.id, {
    customer: cus,
    start_time: minute - 40 * DAY,
    end_time: minute + 3600,
  });
  expect(data.length).toBeLessThanOrEqual(1);
  return data[0]?.aggregated_value ?? 0;
}

/** What the meter makes of 4, 9 and 2 for one customer. */
async function sumOf(setup: Record<string, string>): Promise<number> {
  await control('/mock/meters', { event_name: 'ai_tokens', ...setup });
  for (const value of ['4', '9', '2']) {
    const { body } = await send({
      event_name: 'ai_tokens',
      [`payload[${setup.customer_key ?? 'stripe_customer_id'}]`]: cus,
      [`payload[${setup.value_key ?? 'value'}]`]: value,
    });
    expect((await seen()).errors.map((e: { identifier: string }) => e.identifier)).not.toContain(
      body.identifier,
    );
  }
  return sum();
}

const seen = async () => (await fetch(`${mock.url}/mock/meter-events`)).json();

beforeEach(async () => {
  await control('/mock/meters', {
    event_name: 'ai_tokens',
    formula: 'sum',
    customer_key: 'stripe_customer_id',
    value_key: 'value',
  });
  await control('/mock/meter-events/config', { duplicate: 'drop', invalid: 'report' });
  meter = (await stripe.billing.meters.list({ status: 'active' })).data.find(
    (m) => m.event_name === 'ai_tokens',
  ) as Stripe.Billing.Meter;
  cus = (await stripe.customers.create({ email: 'owner@example.test' })).id;
});

describe('POST /mock/meters: a meter that counts in another way', () => {
  it.each([
    [{ formula: 'sum' }, 15],
    [{ formula: 'count' }, 3],
    [{ formula: 'last' }, 2],
    [{ customer_key: 'customer', value_key: 'tokens' }, 15],
  ])('%o', async (setup, expected) => {
    expect(await sumOf(setup)).toBe(expected);
    const [listed] = (await stripe.billing.meters.list({ status: 'active' })).data;
    expect(listed).toMatchObject({
      default_aggregation: { formula: setup.formula ?? 'sum' },
      customer_mapping: { event_payload_key: setup.customer_key ?? 'stripe_customer_id' },
      value_settings: { event_payload_key: setup.value_key ?? 'value' },
    });
  });

  it('refuses an unknown formula', async () => {
    const answer = await control('/mock/meters', { event_name: 'ai_tokens', formula: 'max' });
    expect(answer).toMatchObject({ status: 400, body: { error: { param: 'formula' } } });
  });
});

describe('POST /v1/billing/meter_events', () => {
  it('answers the event and counts decimals and corrections', async () => {
    const at = seconds() - 60;
    const { status, body } = await send(
      fieldsOf({ identifier: `one-${cus}`, timestamp: String(at) }),
    );
    expect(status).toBe(200);
    expect(body).toEqual({
      object: 'billing.meter_event',
      created: expect.any(Number),
      event_name: 'ai_tokens',
      identifier: `one-${cus}`,
      livemode: false,
      payload: { stripe_customer_id: cus, value: '5' },
      timestamp: at,
    });
    expect((await seen()).events.at(-1)).toEqual(body);
    // Without an identifier each event gets one, and the time is now.
    const plain = await send(fieldsOf({ 'payload[value]': '1.5' }));
    expect(plain.body.identifier).toBeTruthy();
    expect(plain.body.timestamp).toBeGreaterThan(at);
    await send(fieldsOf({ 'payload[value]': '-2' }));
    expect(await sum()).toBe(4.5);
  });

  it('refuses a missing parameter and one that is too long', async () => {
    const bad = async (fields: Fields, param: string) =>
      expect(await send(fields)).toMatchObject({ status: 400, body: { error: { param } } });
    await bad(without('event_name'), 'event_name');
    await bad({ event_name: 'ai_tokens' }, 'payload');
    await bad(fieldsOf({ identifier: 'x'.repeat(101) }), 'identifier');
    await bad(fieldsOf({ timestamp: 'yesterday' }), 'timestamp');
    expect((await send(fieldsOf({ identifier: 'x'.repeat(100) }))).status).toBe(200);
  });

  it('takes an event it cannot count, counts nothing and lists it; or refuses it', async () => {
    const cases: [string, Fields][] = [
      ['no_meter', fieldsOf({ event_name: 'nothing' })],
      ['meter_event_no_customer_defined', without('payload[stripe_customer_id]')],
      ['meter_event_customer_not_found', fieldsOf({ 'payload[stripe_customer_id]': 'cus_no' })],
      ['meter_event_value_not_found', without('payload[value]')],
      ['meter_event_invalid_value', fieldsOf({ 'payload[value]': 'many' })],
      ['meter_event_invalid_value', fieldsOf({ 'payload[value]': '' })],
      ['timestamp_too_far_in_past', fieldsOf({ timestamp: String(seconds() - 36 * DAY) })],
      ['timestamp_in_future', fieldsOf({ timestamp: String(seconds() + 360) })],
    ];
    const before = await seen();
    for (const [i, [code, fields]] of cases.entries()) {
      const identifier = `bad-${cus}-${i}`;
      expect((await send({ ...fields, identifier })).status).toBe(200);
      expect((await seen()).errors.at(-1)).toEqual({ code, identifier });
    }
    await control('/mock/meter-events/config', { invalid: 'refuse' });
    for (const [code, fields] of cases) {
      expect(await send(fields)).toMatchObject({ status: 400, body: { error: { code } } });
    }
    const after = await seen();
    expect(after.events).toEqual(before.events);
    expect(after.errors.length).toBe(before.errors.length + cases.length);
    expect(await sum()).toBe(0);
  });

  it('counts nothing for a meter that is switched off, and keeps its id', async () => {
    await control('/mock/meters', { event_name: 'ai_tokens', active: false });
    expect((await stripe.billing.meters.list({ status: 'inactive' })).data).toMatchObject([
      { id: meter.id, status: 'inactive' },
    ]);
    expect((await send(fieldsOf())).status).toBe(200);
    expect((await seen()).errors.at(-1).code).toBe('archived_meter');
    await control('/mock/meters', { event_name: 'ai_tokens', active: true });
    expect((await stripe.billing.meters.list({ status: 'active' })).data[0]?.id).toBe(meter.id);
    expect(await sum()).toBe(0);
  });

  it('counts an identifier once for 24 hours after it was kept', async () => {
    const identifier = `day-${cus}`;
    await send(fieldsOf({ identifier }));
    const { repeats } = await seen();
    const age = (by: number) =>
      mock.state.meterIdentifiers.set(identifier, mock.state.meterIdentifiers.get(identifier) - by);
    // Another value or customer under the same identifier is a repeat all the same.
    expect((await send(fieldsOf({ identifier, 'payload[value]': '9' }))).status).toBe(200);
    age(DAY - 60);
    await control('/mock/meter-events/config', { duplicate: 'refuse' });
    expect(await send(fieldsOf({ identifier }))).toMatchObject({
      status: 400,
      body: { error: { type: 'invalid_request_error', code: 'duplicate_meter_event' } },
    });
    expect(await sum()).toBe(5);
    expect((await seen()).repeats).toBe(repeats + 2);
    age(60);
    expect((await send(fieldsOf({ identifier }))).status).toBe(200);
    expect(await sum()).toBe(10);
    await control('/mock/meter-events/forget');
    expect((await send(fieldsOf({ identifier }))).status).toBe(200);
    expect(await sum()).toBe(15);
  });

  it('fails as often as ordered, before or after the event is kept, for one or for all', async () => {
    const other = (await stripe.customers.create({})).id;
    await control('/mock/meter-events/fail', { customer: cus, mode: 'before', times: 2 });
    expect((await send(fieldsOf({ 'payload[stripe_customer_id]': other }))).status).toBe(200);
    const statuses = [];
    for (let i = 0; i < 3; i += 1) statuses.push((await send(fieldsOf())).status);
    expect(statuses).toEqual([500, 500, 200]);
    expect(await sum()).toBe(5);
    await control('/mock/meter-events/fail', { mode: 'after' });
    expect(await send(fieldsOf())).toMatchObject({
      status: 500,
      body: { error: { type: 'api_error' } },
    });
    expect(await sum()).toBe(10);
    expect((await send(fieldsOf())).status).toBe(200);
  });
});

describe('the summaries and the controls', () => {
  it('refuses times beside a minute, an empty range, and an unknown meter or customer', async () => {
    const to = Math.floor(seconds() / 60) * 60;
    const ask = async (
      over: Partial<Stripe.Billing.MeterListEventSummariesParams>,
      id = meter.id,
    ) =>
      stripe.billing.meters
        .listEventSummaries(id, { customer: cus, start_time: to - 60, end_time: to, ...over })
        .then(
          () => 200,
          (e: Stripe.errors.StripeError) => e.statusCode,
        );
    expect(await ask({})).toBe(200);
    expect(await ask({ start_time: to - 59 })).toBe(400);
    expect(await ask({ end_time: to + 1 })).toBe(400);
    expect(await ask({ start_time: to })).toBe(400);
    expect(await ask({ customer: 'cus_no' })).toBe(404);
    expect(await ask({}, 'mtr_no')).toBe(404);
  });

  it('a metered price needs an active meter, a price per seat has none', async () => {
    const price = { lookup_key: 'm.ai', unit_amount: 1, usage_type: 'metered' };
    const status = async (over: object) =>
      (await control('/mock/prices', { ...price, ...over })).status;
    expect(await status({ meter: 'mtr_no' })).toBe(400);
    expect(await status({ usage_type: 'licensed', meter: meter.id })).toBe(400);
    await control('/mock/meters', { event_name: 'ai_tokens', active: false });
    expect(await status({})).toBe(400);
    await control('/mock/meters', { event_name: 'ai_tokens' });
    const made = await control('/mock/prices', price);
    expect(made.body.recurring).toMatchObject({ usage_type: 'metered', meter: meter.id });
  });

  it('refuses settings it does not know', async () => {
    const status = async (path: string, body: object) => (await control(path, body)).status;
    expect(await status('/mock/meter-events/config', { duplicate: 'keep' })).toBe(400);
    expect(await status('/mock/meter-events/config', { invalid: 'keep' })).toBe(400);
    expect(await status('/mock/meter-events/fail', { mode: 'during' })).toBe(400);
    expect(await status('/mock/meter-events/fail', { mode: 'after', times: 0 })).toBe(400);
    expect(await status('/mock/meters', {})).toBe(400);
  });

  it('an item added twice under one idempotency key is added once', async () => {
    const seats = (await stripe.prices.list({ lookup_keys: ['standard'] })).data[0];
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: seats?.id as string, quantity: 1 }],
      success_url: 'https://app.erp.test/done',
    });
    await mock.pay(session.id);
    const paid = await stripe.checkout.sessions.retrieve(session.id);
    const subscription = paid.subscription as string;
    const metered = (
      await control('/mock/prices', { lookup_key: 'i.ai', unit_amount: 1, usage_type: 'metered' })
    ).body;
    const add = (price: string) =>
      stripe.subscriptionItems.create({ subscription, price }, { idempotencyKey: 'one-item' });
    // A refused request leaves the key free.
    await expect(add('price_no')).rejects.toMatchObject({ statusCode: 400, param: 'price' });
    const item = await add(metered.id);
    expect((await add(metered.id)).id).toBe(item.id);
    await expect(add(seats?.id as string)).rejects.toMatchObject({
      type: 'StripeIdempotencyError',
    });
    expect((await stripe.subscriptions.retrieve(subscription)).items.data).toHaveLength(2);
  });
});
