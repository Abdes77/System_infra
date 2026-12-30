// The Stripe calls of the meter job (T06DS01c) against the stand-in of tools/stripe-mock: each
// request as it leaves, a repeated identifier dropped and refused, an answer that got lost, the
// window of a timestamp, the sum of a month, the metered price and the one metered item.

import { closeConnections } from '@erp/db/testing';
import Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseForm, startStripeMock } from '../../../../tools/stripe-mock/server.mjs';
import {
  createStripeClient,
  ensureMeteredItem,
  findMeter,
  type MeterEventInput,
  type MeteredItemInput,
  meteredPrice,
  meterSum,
  reportMeterEvent,
  seatItem,
} from '../../src/billing/index.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

interface Request {
  call: string;
  params: Record<string, unknown>;
  timeout: number;
  key: string | undefined;
}

const MINUTE = 60;
const DAY = 86_400;

/** Every request the client sent, as it left. */
const requests: Request[] = [];
/** Requests to come that Stripe takes and whose connection is then closed, with this code. */
const closed: string[] = [];
const node = Stripe.createNodeHttpClient();
class RecordingClient extends Stripe.HttpClient {
  override getClientName(): string {
    return 'recording';
  }
  override async makeRequest(...args: Parameters<Stripe.HttpClient['makeRequest']>) {
    const [, , path, method, headers, body, , timeout] = args;
    const [route, query] = path.split('?');
    requests.push({
      call: `${method} ${route}`,
      params: parseForm(method === 'GET' ? (query ?? '') : body),
      timeout,
      key: (headers as Record<string, string | undefined>)['Idempotency-Key'],
    });
    const answer = await node.makeRequest(...args);
    const code = method === 'POST' ? closed.shift() : undefined;
    if (code) throw Object.assign(new Error('the connection was closed'), { code });
    return answer;
  }
}

let mock: Awaited<ReturnType<typeof startStripeMock>>;
/** Sets things up and looks at them; its requests are not recorded. */
let plain: Stripe;
/** The client under test. Its own default is two retries, as with a real key. */
let deps: { stripe: Stripe };
let meterId = '';
let ai: Stripe.Price;
let aiPlus: Stripe.Price;

async function control<T>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}

beforeAll(async () => {
  mock = await startStripeMock({ port: 0 });
  plain = createStripeClient({ mockUrl: mock.url });
  deps = {
    stripe: new Stripe('sk_test_meter_calls', {
      host: '127.0.0.1',
      port: mock.port,
      protocol: 'http',
      httpClient: new RecordingClient(),
      maxNetworkRetries: 2,
      telemetry: false,
    }),
  };
  meterId = (await findMeter('ai_tokens', deps)) as string;
  const metered = { unit_amount: 7, usage_type: 'metered' };
  ai = await control('/mock/prices', { lookup_key: 'standard.ai', ...metered });
  aiPlus = await control('/mock/prices', { lookup_key: 'plus.ai', ...metered });
});
afterAll(async () => {
  await mock?.close();
});
afterEach(async () => {
  vi.useRealTimers();
  await control('/mock/meter-events/config', { duplicate: 'drop', invalid: 'report' });
});

const seconds = () => Math.floor(Date.now() / 1000);
const customer = async () => (await plain.customers.create({ email: 'o@example.test' })).id;
let made = 0;

/** An event of 25 tokens, now, under an identifier of its own. */
function eventOf(customerId: string, over: Partial<MeterEventInput> = {}): MeterEventInput {
  made += 1;
  const identifier = `event-${made}`;
  return {
    eventName: 'ai_tokens',
    customerId,
    value: 25,
    identifier,
    timestamp: seconds(),
    ...over,
  };
}

/** What the stand-in counted for a customer in the last 40 days and the next hour. */
function counted(customerId: string): Promise<number> {
  const minute = Math.floor(seconds() / MINUTE) * MINUTE;
  return meterSum(
    { meterId, customerId, from: minute - 40 * DAY, to: minute + 60 * MINUTE },
    { stripe: plain },
  );
}

async function thrown(call: Promise<unknown>): Promise<Stripe.errors.StripeError> {
  const error = await call.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(plain.errors.StripeError);
  return error as Stripe.errors.StripeError;
}

/** The requests `work` sent. */
async function sent(work: () => Promise<unknown>): Promise<Request[]> {
  const before = requests.length;
  await work();
  return requests.slice(before);
}

describe('findMeter', () => {
  it('asks for the active meters and finds the one of the name, on a later page too', async () => {
    const [request, ...more] = await sent(async () => {
      expect(await findMeter('ai_tokens', deps)).toBe(meterId);
    });
    expect(more).toEqual([]);
    expect(request).toMatchObject({
      call: 'GET /v1/billing/meters',
      params: { status: 'active', limit: '100' },
      timeout: 3000,
    });
    // Newest first, so a hundred newer meters push it to the second page.
    for (let i = 0; i < 100; i += 1) await control('/mock/meters', { event_name: `other_${i}` });
    const pages = await sent(async () => {
      expect(await findMeter('ai_tokens', deps)).toBe(meterId);
    });
    expect(pages.map((p) => p.timeout)).toEqual([3000, 3000]);
    for (let i = 0; i < 100; i += 1) {
      await control('/mock/meters', { event_name: `other_${i}`, active: false });
    }
  });

  it('answers null for an unknown and for an inactive meter', async () => {
    expect(await findMeter('nothing', deps)).toBeNull();
    await control('/mock/meters', { event_name: 'ai_tokens', active: false });
    expect(await findMeter('ai_tokens', deps)).toBeNull();
    await control('/mock/meters', { event_name: 'ai_tokens', active: true });
    expect(await findMeter('ai_tokens', deps)).toBe(meterId);
  });
});

describe('findMeter: a meter that counts in another way', () => {
  const NAME = 'other_way';
  const RIGHT = { formula: 'sum', customer_key: 'stripe_customer_id', value_key: 'value' };
  const logged = vi.fn();
  beforeEach(async () => {
    logged.mockReset();
    vi.spyOn(console, 'error').mockImplementation(logged);
    await control('/mock/meters', { event_name: NAME, ...RIGHT });
  });
  afterEach(() => {
    vi.mocked(console.error).mockRestore();
  });

  it.each([
    { formula: 'count' },
    { formula: 'last' },
    { customer_key: 'customer' },
    { value_key: 'tokens' },
  ])('%o: null, logged with a code of its own', async (setup) => {
    expect(await findMeter(NAME, deps)).toMatch(/^mtr/);
    expect(logged).not.toHaveBeenCalled();
    await control('/mock/meters', { event_name: NAME, ...setup });
    expect(await findMeter(NAME, deps)).toBeNull();
    expect(logged.mock.calls).toEqual([['meter.wrong_setup']]);
    // One that is not active, or not there, is no such meter: nothing of this kind to log.
    await control('/mock/meters', { event_name: NAME, active: false });
    expect(await findMeter(NAME, deps)).toBeNull();
    expect(logged).toHaveBeenCalledTimes(1);
  });
});

describe('meteredPrice', () => {
  it('answers the active price of the lookup key', async () => {
    const [request] = await sent(async () => {
      expect(await meteredPrice('standard.ai', meterId, deps)).toMatchObject({
        id: ai.id,
        recurring: { usage_type: 'metered', meter: meterId },
      });
    });
    expect(request).toMatchObject({
      call: 'GET /v1/prices',
      params: { lookup_keys: ['standard.ai'], active: 'true', limit: '1' },
      timeout: 3000,
    });
  });

  it('answers null without one', async () => {
    expect(await meteredPrice('none.ai', meterId, deps)).toBeNull();
    const old = await control<Stripe.Price>('/mock/prices', {
      lookup_key: 'old.ai',
      unit_amount: 7,
      usage_type: 'metered',
    });
    mock.state.prices.get(old.id).active = false;
    expect(await meteredPrice('old.ai', meterId, deps)).toBeNull();
  });

  it('answers wrong_meter for a price per seat and for one of another meter', async () => {
    expect(await meteredPrice('standard', meterId, deps)).toBe('wrong_meter');
    const other = await control<Stripe.Billing.Meter>('/mock/meters', { event_name: 'other' });
    await control('/mock/prices', {
      lookup_key: 'other.ai',
      unit_amount: 7,
      usage_type: 'metered',
      meter: other.id,
    });
    expect(await meteredPrice('other.ai', meterId, deps)).toBe('wrong_meter');
    expect(await meteredPrice('other.ai', other.id, deps)).toMatchObject({
      lookup_key: 'other.ai',
    });
  });
});

describe('reportMeterEvent', () => {
  it('sends the name, the customer, the value, the identifier and the time', async () => {
    const id = await customer();
    const event = eventOf(id, { value: 1_250_000 });
    const all = await sent(async () => expect(await reportMeterEvent(event, deps)).toBe('sent'));
    expect(all).toEqual([
      {
        call: 'POST /v1/billing/meter_events',
        params: {
          event_name: 'ai_tokens',
          payload: { stripe_customer_id: id, value: '1250000' },
          identifier: event.identifier,
          timestamp: String(event.timestamp),
        },
        timeout: 3000,
        key: expect.toBeOneOf([undefined, expect.any(String)]),
      },
    ]);
    expect(await counted(id)).toBe(1_250_000);
  });

  it.each([
    { duplicate: 'drop', answer: 'sent' },
    { duplicate: 'refuse', answer: 'duplicate' },
  ])('a repeated identifier ($duplicate) counts once', async ({ duplicate, answer }) => {
    await control('/mock/meter-events/config', { duplicate });
    const id = await customer();
    const event = eventOf(id);
    expect(await reportMeterEvent(event, deps)).toBe('sent');
    expect(await reportMeterEvent(event, deps)).toBe(answer);
    expect(await counted(id)).toBe(25);
    // Once Stripe forgot the identifier, the same event counts again.
    await control('/mock/meter-events/forget');
    expect(await reportMeterEvent(event, deps)).toBe('sent');
    expect(await counted(id)).toBe(50);
  });

  it('throws every other refusal', async () => {
    const id = await customer();
    // Refused whatever the setting: the page allows an identifier 100 characters.
    const long = await thrown(reportMeterEvent(eventOf(id, { identifier: 'x'.repeat(101) }), deps));
    expect(long).toMatchObject({ statusCode: 400, param: 'identifier' });
    await control('/mock/meter-events/config', { invalid: 'refuse', duplicate: 'refuse' });
    const codeOf = async (over: Partial<MeterEventInput>) => {
      const error = await thrown(reportMeterEvent(eventOf(id, over), deps));
      expect(error.statusCode).toBe(400);
      return error.code;
    };
    expect(await codeOf({ customerId: 'cus_nobody' })).toBe('meter_event_customer_not_found');
    expect(await codeOf({ eventName: 'nothing' })).toBe('no_meter');
    expect(await codeOf({ value: Number.NaN })).toBe('meter_event_invalid_value');
    expect(await counted(id)).toBe(0);
  });

  it('answers sent for an event that Stripe reports later as one it cannot count', async () => {
    const id = await customer();
    const event = eventOf('cus_nobody');
    expect(await reportMeterEvent(event, deps)).toBe('sent');
    expect(mock.state.meterErrors.at(-1)).toEqual({
      code: 'meter_event_customer_not_found',
      identifier: event.identifier,
    });
    expect(await counted(id)).toBe(0);
  });

  it('an event lost before it was kept counts when it is sent again', async () => {
    const id = await customer();
    const event = eventOf(id);
    await control('/mock/meter-events/fail', { customer: id, mode: 'before' });
    // One request: the client does not try again by itself.
    const tries = await sent(async () => {
      expect((await thrown(reportMeterEvent(event, deps))).statusCode).toBe(500);
    });
    expect(tries).toHaveLength(1);
    expect(await counted(id)).toBe(0);
    expect(await reportMeterEvent(event, deps)).toBe('sent');
    expect(await counted(id)).toBe(25);
  });

  it.each([
    { duplicate: 'drop', answer: 'sent' },
    { duplicate: 'refuse', answer: 'duplicate' },
  ])('an answer lost after it was kept ($duplicate) counts once', async ({ duplicate, answer }) => {
    await control('/mock/meter-events/config', { duplicate });
    const id = await customer();
    const event = eventOf(id);
    await control('/mock/meter-events/fail', { customer: id, mode: 'after' });
    expect((await thrown(reportMeterEvent(event, deps))).statusCode).toBe(500);
    expect(await counted(id)).toBe(25);
    expect(await reportMeterEvent(event, deps)).toBe(answer);
    expect(await counted(id)).toBe(25);
  });

  it.each(['ECONNRESET', 'EPIPE'])(
    'the client sends a request once more by itself when the connection was closed (%s): counted once',
    async (code) => {
      const id = await customer();
      closed.push(code);
      const tries = await sent(async () => {
        expect(await reportMeterEvent(eventOf(id), deps)).toBe('sent');
      });
      expect(tries.map((t) => t.call)).toEqual(Array(2).fill('POST /v1/billing/meter_events'));
      expect(tries[0]?.key).toEqual(expect.any(String));
      expect(tries[1]).toEqual(tries[0]);
      expect(await counted(id)).toBe(25);
    },
  );

  it.each([
    { name: '34 days old', offset: -34 * DAY, code: null },
    { name: '36 days old', offset: -36 * DAY, code: 'timestamp_too_far_in_past' },
    { name: '4 minutes ahead', offset: 4 * MINUTE, code: null },
    { name: '6 minutes ahead', offset: 6 * MINUTE, code: 'timestamp_in_future' },
  ])('a timestamp $name', async ({ offset, code }) => {
    const id = await customer();
    const event = eventOf(id, { timestamp: seconds() + offset });
    expect(await reportMeterEvent(event, deps)).toBe('sent');
    expect(await counted(id)).toBe(code ? 0 : 25);
    if (!code) return;
    expect(mock.state.meterErrors.at(-1)).toEqual({ code, identifier: event.identifier });
    await control('/mock/meter-events/config', { invalid: 'refuse' });
    expect(await thrown(reportMeterEvent(event, deps))).toMatchObject({ statusCode: 400, code });
  });
});

describe('meterSum', () => {
  it('sums a month from its first to its last second, for this customer only', async () => {
    // Only the clock is held: November is inside the 35 days, both ends of it.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 3, 12) });
    const from = Date.UTC(2026, 10, 1) / 1000;
    const to = Date.UTC(2026, 11, 1) / 1000;
    const id = await customer();
    const events: [number, number][] = [
      [from - 1, 1],
      [from, 10],
      [to - 1, 100],
      [to, 1000],
    ];
    for (const [timestamp, value] of events) {
      await reportMeterEvent(eventOf(id, { timestamp, value }), deps);
    }
    await reportMeterEvent(eventOf(await customer(), { timestamp: from, value: 5 }), deps);
    const [request, ...more] = await sent(async () => {
      expect(await meterSum({ meterId, customerId: id, from, to }, deps)).toBe(110);
    });
    expect(more).toEqual([]);
    expect(request).toMatchObject({
      call: `GET /v1/billing/meters/${meterId}/event_summaries`,
      params: { customer: id, start_time: String(from), end_time: String(to) },
      timeout: 3000,
    });
    expect(Object.keys(request?.params ?? {})).toHaveLength(3);
  });

  it('is 0 without a summary, and throws for times beside a minute', async () => {
    const customerId = await customer();
    const to = Math.floor(seconds() / MINUTE) * MINUTE;
    const from = to - DAY;
    expect(await meterSum({ meterId, customerId, from, to }, deps)).toBe(0);
    for (const range of [
      { from: from + 1, to },
      { from, to: to - 1 },
    ]) {
      const error = await thrown(meterSum({ meterId, customerId, ...range }, deps));
      expect(error.statusCode).toBe(400);
    }
  });
});

describe('ensureMeteredItem', () => {
  /** A paid subscription of two seats, and the input that asks for the item of `standard.ai`. */
  async function subscribed(seatKey = 'standard'): Promise<MeteredItemInput> {
    const seats = (await plain.prices.list({ lookup_keys: [seatKey] })).data[0]?.id as string;
    const session = await plain.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: seats, quantity: 2 }],
      success_url: 'https://app.erp.test/done',
    });
    await mock.pay(session.id);
    const paid = await plain.checkout.sessions.retrieve(session.id);
    return {
      subscriptionId: paid.subscription as string,
      customerId: paid.customer as string,
      meterId,
      price: ai,
      keep: false,
    };
  }

  const itemsOf = async (input: MeteredItemInput) =>
    (await plain.subscriptions.retrieve(input.subscriptionId)).items.data;
  const pricesOf = async (input: MeteredItemInput) =>
    (await itemsOf(input))
      .filter((i) => i.price.recurring?.usage_type === 'metered')
      .map((i) => i.price.id);

  it('adds the item without a quantity; called twice it adds one', async () => {
    const input = await subscribed();
    const [seat] = await itemsOf(input);
    const all = await sent(async () => {
      expect(await ensureMeteredItem(input, deps)).toBe('added');
    });
    expect(all).toMatchObject([
      { call: `GET /v1/subscriptions/${input.subscriptionId}`, params: {}, timeout: 3000 },
      { call: 'POST /v1/subscription_items', timeout: 3000, key: expect.stringMatching(/:\d+$/) },
      // What the subscription holds now: the item, once.
      { call: `GET /v1/subscriptions/${input.subscriptionId}`, params: {}, timeout: 3000 },
    ]);
    expect(all[1]?.params).toEqual({ subscription: input.subscriptionId, price: ai.id });
    const again = await sent(async () => {
      expect(await ensureMeteredItem(input, deps)).toBe('ok');
    });
    expect(again.map((r) => r.call)).toEqual([`GET /v1/subscriptions/${input.subscriptionId}`]);
    expect(await pricesOf(input)).toEqual([ai.id]);
    expect(seatItem(await plain.subscriptions.retrieve(input.subscriptionId))).toEqual(seat);
  });

  it('two processes at the same moment add one item', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const input = await subscribed();
    // Both have read the subscription without the item before either adds it.
    const real = deps.stripe.subscriptions.retrieve.bind(deps.stripe.subscriptions);
    let waiting = 0;
    let open = () => {};
    const both = new Promise<void>((done) => {
      open = done;
    });
    const spy = vi.spyOn(deps.stripe.subscriptions, 'retrieve').mockImplementation((async (
      ...args: Parameters<typeof real>
    ) => {
      const found = await real(...args);
      waiting += 1;
      if (waiting === 2) open();
      await both;
      return found;
    }) as typeof real);
    try {
      const done = await Promise.allSettled([
        ensureMeteredItem(input, deps),
        ensureMeteredItem(input, deps),
      ]);
      expect(done.map((d) => d.status)).toContain('fulfilled');
      for (const d of done) {
        if (d.status === 'rejected') expect(d.reason.code).toBe('idempotency_key_in_use');
        else expect(d.value).toBe('added');
      }
    } finally {
      spy.mockRestore();
    }
    expect(await pricesOf(input)).toEqual([ai.id]);
  });

  it('two processes on both sides of a full minute: two items are there, and it is told at once', async () => {
    const input = await subscribed();
    const minute = Math.ceil(Date.now() / 60_000) * 60_000;
    vi.useFakeTimers({ toFake: ['Date'], now: minute - 200 });
    // Neither sees the item of the other: both have read the subscription before one adds it.
    const real = deps.stripe.subscriptionItems.create.bind(deps.stripe.subscriptionItems);
    const asked: (() => void)[] = [];
    const both = vi.spyOn(deps.stripe.subscriptionItems, 'create').mockImplementation(((
      ...args: Parameters<typeof real>
    ) => {
      // The second one looks at the clock after midnight of the minute.
      vi.setSystemTime(minute + 200);
      return new Promise((done) => {
        asked.push(() => done(real(...args)));
        if (asked.length === 2) for (const go of asked) go();
      });
    }) as typeof real);
    try {
      const done = await Promise.allSettled([
        ensureMeteredItem(input, deps),
        ensureMeteredItem(input, deps),
      ]);
      const keys = both.mock.calls.map(([, options]) => options?.idempotencyKey);
      expect(new Set(keys).size).toBe(2);
      expect(await pricesOf(input)).toEqual([ai.id, ai.id]);
      // The one that looks last always sees both; the other one may have looked before.
      const refused = done.filter((d) => d.status === 'rejected');
      expect(refused.length).toBeGreaterThan(0);
      for (const d of refused) expect(d.reason.code).toBe('two_metered_items');
    } finally {
      both.mockRestore();
    }
  });

  it('an item removed in the minute it was added: the replayed answer is not taken for an item', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const input = await subscribed();
    expect(await ensureMeteredItem(input, deps)).toBe('added');
    const { items } = mock.state.subscriptions.get(input.subscriptionId);
    items.data = items.data.filter((i: Stripe.SubscriptionItem) => i.price.id !== ai.id);
    await expect(ensureMeteredItem(input, deps)).rejects.toMatchObject({ code: 'no_metered_item' });
    expect(await pricesOf(input)).toEqual([]);
  });

  describe('a metered price with another interval than the seats', () => {
    let yearly: Stripe.Price;
    beforeAll(async () => {
      await control('/mock/prices', { lookup_key: 'yearly', unit_amount: 9000, interval: 'year' });
      yearly = await control('/mock/prices', {
        lookup_key: 'yearly.ai',
        unit_amount: 7,
        interval: 'year',
        usage_type: 'metered',
      });
    });

    it.each([
      { seats: 'standard', name: 'yearly on monthly seats' },
      { seats: 'yearly', name: 'monthly on yearly seats' },
    ])('$name: refused, nothing added, swapped or taken as it is', async ({ seats }) => {
      const input = await subscribed(seats);
      const [right, wrong] = seats === 'yearly' ? [yearly, ai] : [ai, yearly];
      const before = await itemsOf(input);
      for (const keep of [false, true]) {
        expect(await ensureMeteredItem({ ...input, price: wrong, keep }, deps)).toBe(
          'wrong_interval',
        );
      }
      expect(await itemsOf(input)).toEqual(before);
      expect(await ensureMeteredItem({ ...input, price: right }, deps)).toBe('added');
      expect(await ensureMeteredItem({ ...input, price: wrong }, deps)).toBe('wrong_interval');
      expect(await pricesOf(input)).toEqual([right.id]);
    });

    it('one that is there already is not reported for, but for use that was made under it', async () => {
      const input = { ...(await subscribed()), price: yearly };
      await plain.subscriptionItems.create({
        subscription: input.subscriptionId,
        price: yearly.id,
      });
      expect(await ensureMeteredItem(input, deps)).toBe('wrong_interval');
      expect(await ensureMeteredItem({ ...input, keep: true }, deps)).toBe('ok');
      // The right price takes its place.
      expect(await ensureMeteredItem({ ...input, price: ai }, deps)).toBe('swapped');
      expect(await pricesOf(input)).toEqual([ai.id]);
    });
  });

  it('a plan change swaps the price in place; with keep the old one stays', async () => {
    const input = await subscribed();
    await ensureMeteredItem(input, deps);
    const before = await itemsOf(input);
    const item = before.find((i) => i.price.id === ai.id) as Stripe.SubscriptionItem;
    const changed = { ...input, price: aiPlus };

    expect(await ensureMeteredItem({ ...changed, keep: true }, deps)).toBe('ok');
    expect(await itemsOf(input)).toEqual(before);

    const all = await sent(async () => {
      expect(await ensureMeteredItem(changed, deps)).toBe('swapped');
    });
    expect(all[1]).toMatchObject({
      call: `POST /v1/subscription_items/${item.id}`,
      timeout: 3000,
    });
    expect(all[1]?.params).toEqual({
      price: aiPlus.id,
      proration_behavior: 'create_prorations',
    });
    expect(await pricesOf(input)).toEqual([aiPlus.id]);
    expect((await itemsOf(input)).map((i) => i.id)).toEqual(before.map((i) => i.id));
    expect(await ensureMeteredItem(changed, deps)).toBe('ok');
  });

  it('without a price it adds and changes nothing; an item that is there is ok with keep', async () => {
    const input = { ...(await subscribed()), price: null };
    expect(await ensureMeteredItem(input, deps)).toBe('no_price');
    expect(await ensureMeteredItem({ ...input, keep: true }, deps)).toBe('no_price');
    expect(await pricesOf(input)).toEqual([]);
    // `keep` holds an item that is there; one that is missing is added.
    expect(await ensureMeteredItem({ ...input, price: ai, keep: true }, deps)).toBe('added');
    expect(await ensureMeteredItem(input, deps)).toBe('no_price');
    expect(await ensureMeteredItem({ ...input, keep: true }, deps)).toBe('ok');
    expect(await pricesOf(input)).toEqual([ai.id]);
  });

  it("leaves another customer's subscription untouched", async () => {
    const input = { ...(await subscribed()), customerId: await customer() };
    const before = await itemsOf(input);
    const all = await sent(async () => {
      expect(await ensureMeteredItem(input, deps)).toBe('wrong_customer');
    });
    expect(all.map((r) => r.call)).toEqual([`GET /v1/subscriptions/${input.subscriptionId}`]);
    expect(await itemsOf(input)).toEqual(before);
  });

  it('leaves the item of another meter, and throws for two items of this one', async () => {
    const input = await subscribed();
    const other = await control<Stripe.Billing.Meter>('/mock/meters', { event_name: 'pages' });
    const pages = await control<Stripe.Price>('/mock/prices', {
      lookup_key: 'pages',
      unit_amount: 1,
      usage_type: 'metered',
      meter: other.id,
    });
    const subscription = input.subscriptionId;
    await plain.subscriptionItems.create({ subscription, price: pages.id });
    expect(await ensureMeteredItem(input, deps)).toBe('added');
    expect(await pricesOf(input)).toEqual([pages.id, ai.id]);

    await plain.subscriptionItems.create({ subscription, price: aiPlus.id });
    const before = await itemsOf(input);
    for (const keep of [false, true]) {
      await expect(ensureMeteredItem({ ...input, keep }, deps)).rejects.toMatchObject({
        code: 'two_metered_items',
      });
    }
    expect(await itemsOf(input)).toEqual(before);
  });

  it('throws for an unknown subscription', async () => {
    const input = { ...(await subscribed()), subscriptionId: 'sub_nope' };
    expect((await thrown(ensureMeteredItem(input, deps))).code).toBe('resource_missing');
  });
});
