// The stand-in's calls for reading revenue (TAB2S05a), through the product's own Stripe client.
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
import { buildEvent, startStripeMock } from '../server.mjs';
import * as literal from './revenue-objects.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Mock = Awaited<ReturnType<typeof startStripeMock>>;

let mock: Mock;
let stripe: Stripe;
/** What the webhook address received; `withhold` answers without passing it on. */
const received: Stripe.Event[] = [];
let withhold = false;

beforeAll(async () => {
  mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string) => {
      if (!withhold) received.push(JSON.parse(payload) as Stripe.Event);
      return { status: 200 };
    },
  });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterAll(async () => {
  await mock.close();
});

async function call(path: string, body: unknown): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${mock.url}${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}
async function control<T>(path: string, body: unknown): Promise<T> {
  const res = await call(path, body);
  expect(res.status).toBe(200);
  return res.body as T;
}

const gone = { statusCode: 404, code: 'resource_missing' };

async function subscribed(trialDays?: number) {
  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: [...mock.state.prices.keys()][0] as string, quantity: 3 }],
    success_url: 'http://localhost/ok',
    customer_email: 'owner@example.test',
    ...(trialDays ? { subscription_data: { trial_period_days: trialDays } } : {}),
  });
  await mock.pay(session.id);
  const done = mock.state.sessions.get(session.id);
  return {
    customer: done.customer as string,
    subscription: done.subscription as string,
    invoice: done.invoice as string,
  };
}

async function paymentOf(invoice: string) {
  const list = await stripe.invoicePayments.list({ invoice });
  expect(list.data).toHaveLength(1);
  return list.data[0] as Stripe.InvoicePayment;
}

async function chargeOf(invoice: string) {
  const intent = (await paymentOf(invoice)).payment.payment_intent as string;
  const id = [...mock.state.charges.values()].find((c) => c.payment_intent === intent).id;
  return stripe.charges.retrieve(id);
}

const typesSince = (n: number) => received.slice(n).map((e) => e.type);

/** Every object's field names, at every depth where both sides hold an object. */
function sameFields(made: unknown, expected: unknown, at: string): void {
  if (Array.isArray(expected)) {
    expect(Array.isArray(made), at).toBe(true);
    for (const item of made as unknown[]) sameFields(item, expected[0], `${at}[]`);
  } else if (expected !== null && typeof expected === 'object') {
    const keys = (o: object) => Object.keys(o).sort();
    expect(keys(made as object), at).toEqual(keys(expected));
    for (const [key, value] of Object.entries(expected)) {
      const own = (made as Record<string, unknown>)[key];
      if (own !== null && value !== null) sameFields(own, value, `${at}.${key}`);
    }
  }
}

/** The pages of a list, one object each. */
async function pages<T extends { id: string }>(
  list: (after?: string) => Promise<Stripe.ApiList<T>>,
): Promise<string[]> {
  const ids: string[] = [];
  for (;;) {
    const page = await list(ids.at(-1));
    ids.push(...page.data.map((o) => o.id));
    if (!page.has_more) return ids;
  }
}

describe('what a paid invoice gets', () => {
  it('pay, renewal, trial end and a change make a payment and a charge of the money paid', async () => {
    const sub = await subscribed();
    const first = await paymentOf(sub.invoice);
    sameFields(first, literal.invoicePayment, 'invoice_payment');
    const charge = await chargeOf(sub.invoice);
    sameFields(charge, literal.charge, 'charge');
    expect(charge).toMatchObject({
      amount: 4500,
      currency: 'eur',
      amount_refunded: 0,
    });
    expect(first).toMatchObject({
      amount_paid: 4500,
      status: 'paid',
      invoice: sub.invoice,
    });
    const invoice = await stripe.invoices.retrieve(sub.invoice);
    expect(invoice.status_transitions.paid_at).toBe(charge.created);

    await stripe.customers.createBalanceTransaction(sub.customer, {
      amount: -1500,
      currency: 'eur',
    });
    const renewal = await mock.renew(sub.subscription, 'paid');
    expect((await paymentOf(renewal.id)).amount_paid).toBe(3000);

    const item = mock.state.subscriptions.get(sub.subscription).items.data[0];
    await stripe.subscriptions.update(sub.subscription, {
      items: [{ id: item.id, quantity: 5 }],
      proration_behavior: 'always_invoice',
    });
    const changed = mock.state.subscriptions.get(sub.subscription).latest_invoice as string;
    expect((await paymentOf(changed)).amount_paid).toBeGreaterThan(0);

    const trial = await subscribed(14);
    expect((await stripe.invoicePayments.list({ invoice: trial.invoice })).data).toEqual([]);
    const ended = await mock.endTrial(trial.subscription, 'paid');
    expect((await paymentOf(ended.invoice.id)).amount_paid).toBe(4500);

    const failed = await mock.renew(sub.subscription, 'failed');
    expect((await stripe.invoicePayments.list({ invoice: failed.id })).data).toEqual([]);
  });
  it('a planted paid invoice of POST /mock/invoices has them, an open one has none', async () => {
    const cus = (await stripe.customers.create({ email: 'b@example.test' })).id;
    const plant = (status: string) =>
      control<Stripe.Invoice>('/mock/invoices', {
        customer: cus,
        currency: 'sek',
        amount_excluding_tax: 1000,
        tax: 250,
        status,
      });
    const paid = await plant('paid');
    expect((await paymentOf(paid.id)).amount_paid).toBe(1250);
    expect(await chargeOf(paid.id)).toMatchObject({
      amount: 1250,
      currency: 'sek',
    });
    const open = await plant('open');
    expect((await stripe.invoicePayments.list({ invoice: open.id })).data).toEqual([]);
    expect((await call('/mock/refunds', { invoice: open.id })).status).toBe(400);
  });
});

describe('invoices, lines and payments', () => {
  it('an invoice carries ten lines, the list has all twelve over two pages, in order', async () => {
    const lines = [...Array(12).keys()].map((i) => ({
      id: `il_twelve${i}`,
      object: 'line_item',
      amount: 100 + i,
    }));
    const invoice = {
      id: 'in_twelve',
      object: 'invoice',
      created: 1_800_000_000,
      status: 'paid',
      lines: {
        object: 'list',
        data: lines.slice(0, 10),
        has_more: true,
        url: '/x',
      },
    };
    await control('/mock/objects', {
      invoices: [invoice],
      lines: { in_twelve: lines },
    });
    const got = await stripe.invoices.retrieve('in_twelve');
    expect(got.lines.data.map((l) => l.id)).toEqual(lines.slice(0, 10).map((l) => l.id));
    expect(got.lines.has_more).toBe(true);
    const one = await stripe.invoices.listLineItems('in_twelve', { limit: 10 });
    expect(one.has_more).toBe(true);
    const two = await stripe.invoices.listLineItems('in_twelve', {
      limit: 10,
      starting_after: 'il_twelve9',
    });
    expect(two.has_more).toBe(false);
    expect([...one.data, ...two.data].map((l) => l.amount)).toEqual(lines.map((l) => l.amount));
    await expect(stripe.invoices.retrieve('in_nobody')).rejects.toMatchObject(gone);
    await expect(stripe.invoices.listLineItems('in_nobody')).rejects.toMatchObject(gone);
  });

  it('cuts a made invoice of more than ten lines, also in the list', async () => {
    const sub = await subscribed();
    const invoice = mock.state.invoices.get(sub.invoice);
    const line = invoice.lines.data[0];
    invoice.lines.data = [...Array(11).keys()].map((i) => ({
      ...line,
      id: `il_made${i}`,
    }));
    const got = await stripe.invoices.retrieve(sub.invoice);
    const listed = (await stripe.invoices.list({ customer: sub.customer })).data[0];
    for (const shown of [got, listed]) {
      expect(shown?.lines.data).toHaveLength(10);
      expect(shown?.lines.has_more).toBe(true);
    }
    expect((await stripe.invoices.listLineItems(sub.invoice, { limit: 100 })).data).toHaveLength(
      11,
    );
  });

  it('filters invoices by subscription, and refuses one that does not exist', async () => {
    const [mine, other] = [await subscribed(), await subscribed()];
    const renewal = await mock.renew(mine.subscription, 'failed');
    const of = async (params: Stripe.InvoiceListParams) =>
      (await stripe.invoices.list(params)).data.map((i) => i.id).sort();
    expect(await of({ subscription: mine.subscription })).toEqual(
      [mine.invoice, renewal.id].sort(),
    );
    expect(await of({ subscription: mine.subscription, status: 'paid' })).toEqual([mine.invoice]);
    expect(await of({ subscription: other.subscription })).toEqual([other.invoice]);
    expect(await of({ subscription: other.subscription, status: 'void' })).toEqual([]);
    await expect(of({ subscription: 'sub_none' })).rejects.toMatchObject(gone);
  });

  it('filters payments by invoice, type, intent and status, and pages them', async () => {
    const sub = await subscribed();
    await mock.renew(sub.subscription, 'paid');
    const mine = await paymentOf(sub.invoice);
    const intent = mine.payment.payment_intent as string;
    const found = await stripe.invoicePayments.list({
      payment: { type: 'payment_intent', payment_intent: intent },
      status: 'paid',
    });
    expect(found.data.map((p) => p.id)).toEqual([mine.id]);
    expect((await stripe.invoicePayments.list({ status: 'canceled' })).data).toEqual([]);
    const ids = await pages((starting_after) =>
      stripe.invoicePayments.list({ limit: 1, starting_after }),
    );
    expect(ids).toHaveLength(mock.state.invoicePayments.size);
    expect(new Set(ids).size).toBe(ids.length);
    await expect(stripe.invoicePayments.list({ invoice: 'in_nobody' })).rejects.toMatchObject(gone);
    await expect(stripe.invoicePayments.list({ starting_after: 'x' })).rejects.toMatchObject(gone);
    await expect(stripe.charges.retrieve('ch_nobody')).rejects.toMatchObject(gone);
  });
});

describe('refunds', () => {
  it('refunds in two parts and marks the charge', async () => {
    const sub = await subscribed();
    const n = received.length;
    const one = await control<Stripe.Refund>('/mock/refunds', {
      invoice: sub.invoice,
      amount: 1000,
    });
    sameFields(one, literal.refund, 'refund');
    expect(await chargeOf(sub.invoice)).toMatchObject({
      amount_refunded: 1000,
      refunded: false,
    });
    const two = await control<Stripe.Refund>('/mock/refunds', {
      invoice: sub.invoice,
    });
    expect(two.amount).toBe(3500);
    const charge = await chargeOf(sub.invoice);
    expect(charge).toMatchObject({ amount_refunded: 4500, refunded: true });
    expect(typesSince(n)).toEqual(['charge.refunded', 'charge.refunded']);
    sameFields(received.at(-1), literal.chargeRefunded, 'charge.refunded');
    expect((await call('/mock/refunds', { invoice: sub.invoice })).status).toBe(400);
    expect((await call('/mock/refunds', { invoice: 'in_nobody' })).status).toBe(404);

    expect(await stripe.refunds.retrieve(one.id)).toEqual(expect.objectContaining(one));
    const byCharge = await pages((starting_after) =>
      stripe.refunds.list({ charge: charge.id, limit: 1, starting_after }),
    );
    expect(byCharge).toEqual([two.id, one.id]);
    const byIntent = await stripe.refunds.list({
      payment_intent: charge.payment_intent as string,
      created: { gte: one.created },
    });
    expect(byIntent.data).toHaveLength(2);
    const later = { charge: charge.id, created: { gt: two.created } };
    expect((await stripe.refunds.list(later)).data).toEqual([]);
    await expect(stripe.refunds.retrieve('re_nobody')).rejects.toMatchObject(gone);
    await expect(stripe.refunds.list({ charge: 'ch_nobody' })).rejects.toMatchObject(gone);
  });

  it('a pending refund succeeds; another one fails afterwards and leaves the charge', async () => {
    const sub = await subscribed();
    const pending = await control<Stripe.Refund>('/mock/refunds', {
      invoice: sub.invoice,
      amount: 2000,
      status: 'pending',
    });
    expect(pending.status).toBe('pending');
    let n = received.length;
    await control(`/mock/refunds/${pending.id}`, { status: 'succeeded' });
    expect((await stripe.refunds.retrieve(pending.id)).status).toBe('succeeded');
    expect(typesSince(n)).toEqual(['refund.updated']);
    sameFields(received.at(-1), literal.refundUpdated, 'refund.updated');

    n = received.length;
    await control(`/mock/refunds/${pending.id}`, { status: 'failed' });
    expect(typesSince(n)).toEqual(['refund.updated', 'refund.failed']);
    sameFields(received.at(-1), literal.refundFailed, 'refund.failed');
    expect(await chargeOf(sub.invoice)).toMatchObject({
      amount_refunded: 0,
      refunded: false,
    });
    expect((await call(`/mock/refunds/${pending.id}`, { status: 'lost' })).status).toBe(400);
    expect((await call('/mock/refunds/re_nobody', { status: 'failed' })).status).toBe(404);
  });
  it('refuses amounts, statuses and outcomes it cannot take, and changes nothing', async () => {
    const sub = await subscribed();
    const n = received.length;
    for (const amount of [0, -1, 1.5, 4501]) {
      const refunds = await call('/mock/refunds', {
        invoice: sub.invoice,
        amount,
      });
      const disputes = { invoice: sub.invoice, outcome: 'withdrawn', amount };
      expect(refunds.status).toBe(400);
      expect((await call('/mock/disputes', disputes)).status).toBe(400);
    }
    const bad = { invoice: sub.invoice, status: 'lost' };
    expect((await call('/mock/refunds', bad)).status).toBe(400);
    expect((await call('/mock/disputes', { invoice: sub.invoice, outcome: 'x' })).status).toBe(400);
    expect(await chargeOf(sub.invoice)).toMatchObject({
      amount_refunded: 0,
      disputed: false,
    });
    expect(received).toHaveLength(n);
  });

  it('refunds a planted invoice whose payment names the charge itself', async () => {
    const invoice = {
      id: 'in_direct',
      object: 'invoice',
      created: 1,
      status: 'paid',
    };
    const payment = {
      ...literal.invoicePayment,
      id: 'inpay_direct',
      invoice: 'in_direct',
    };
    payment.payment = { type: 'charge', charge: 'ch_direct' };
    const charge = { ...literal.charge, id: 'ch_direct', payment_intent: null };
    await control('/mock/objects', {
      invoices: [invoice],
      invoice_payments: [payment],
      charges: [charge],
    });
    const made = await control<Stripe.Refund>('/mock/refunds', {
      invoice: 'in_direct',
    });
    expect(made).toMatchObject({
      charge: 'ch_direct',
      amount: 4500,
      payment_intent: null,
    });
    expect((await stripe.charges.retrieve('ch_direct')).refunded).toBe(true);
  });
});

describe('disputes', () => {
  it('withdraws and reinstates the funds', async () => {
    const sub = await subscribed();
    const n = received.length;
    const open = await control<Stripe.Dispute>('/mock/disputes', {
      invoice: sub.invoice,
      outcome: 'withdrawn',
    });
    sameFields(open, literal.dispute, 'dispute');
    expect(open.balance_transactions.map((t) => t.amount)).toEqual([-4500]);
    const charge = await chargeOf(sub.invoice);
    expect(charge.disputed).toBe(true);
    await control('/mock/disputes', {
      invoice: sub.invoice,
      outcome: 'reinstated',
    });
    const won = await stripe.disputes.retrieve(open.id);
    expect(won.status).toBe('won');
    expect(won.balance_transactions.map((t) => t.amount)).toEqual([-4500, 4500]);
    for (const move of won.balance_transactions) {
      sameFields(move, literal.balanceTransaction, 'balance_transaction');
    }
    expect(typesSince(n)).toEqual([
      'charge.dispute.funds_withdrawn',
      'charge.dispute.funds_reinstated',
    ]);
    sameFields(received[n], literal.fundsWithdrawn, 'funds_withdrawn');
    sameFields(received[n + 1], literal.fundsReinstated, 'funds_reinstated');
    const again = { invoice: sub.invoice, outcome: 'reinstated' };
    expect((await call('/mock/disputes', again)).status).toBe(400);

    const other = await control<Stripe.Dispute>('/mock/disputes', {
      invoice: sub.invoice,
      outcome: 'withdrawn',
      amount: 500,
    });
    const ids = await pages((starting_after) =>
      stripe.disputes.list({ charge: charge.id, limit: 1, starting_after }),
    );
    expect(ids).toEqual([other.id, open.id]);
    const none = { charge: charge.id, created: { lt: open.created } };
    expect((await stripe.disputes.list(none)).data).toEqual([]);
    await expect(stripe.disputes.retrieve('du_nobody')).rejects.toMatchObject(gone);
    await expect(stripe.disputes.list({ charge: 'ch_nobody' })).rejects.toMatchObject(gone);
  });
});

describe('events', () => {
  it('keeps withheld and unsent events, newest first, filtered and paged', async () => {
    const sub = await subscribed();
    const before = (await stripe.events.list({ limit: 1 })).data[0] as Stripe.Event;
    const n = received.length;
    withhold = true;
    await control('/mock/refunds', { invoice: sub.invoice, amount: 100 });
    withhold = false;
    const sent = mock.state.events.length;
    await control('/mock/refunds', {
      invoice: sub.invoice,
      amount: 100,
      notify: false,
    });
    expect(received).toHaveLength(n);
    expect(mock.state.events).toHaveLength(sent);
    const two = await stripe.events.list({
      types: ['charge.refunded'],
      limit: 2,
    });
    const charge = await chargeOf(sub.invoice);
    expect(two.data.map((e) => (e.data.object as Stripe.Charge).id)).toEqual([
      charge.id,
      charge.id,
    ]);
    expect(two.data.map((e) => (e.data.object as Stripe.Charge).amount_refunded)).toEqual([
      200, 100,
    ]);
    const one = await stripe.events.list({ type: 'charge.refunded', limit: 1 });
    const next = await stripe.events.list({
      type: 'charge.refunded',
      limit: 1,
      starting_after: one.data[0]?.id,
    });
    expect(next.data[0]?.id).toBe(two.data[1]?.id);
    expect(one.has_more).toBe(true);
    const since = await stripe.events.list({
      created: { gte: before.created },
      limit: 100,
    });
    expect(since.data.map((e) => e.created)).toEqual(
      since.data.map((e) => e.created).sort((a, b) => b - a),
    );
    expect((await stripe.events.list({ created: { gt: since.data[0]?.created } })).data).toEqual(
      [],
    );
    await expect(stripe.events.list({ starting_after: 'evt_nobody' })).rejects.toMatchObject(gone);

    const res = await fetch(`${mock.url}/mock/events`);
    const listed = (await res.json()) as object[];
    expect(Object.keys(listed.at(-1) as object).sort()).toEqual(['id', 'status', 'type']);
  });

  it('builds an event of each new type', () => {
    for (const [type, object] of [
      ['charge.refunded', literal.charge],
      ['refund.updated', literal.refund],
      ['refund.failed', literal.refund],
      ['charge.dispute.funds_withdrawn', literal.dispute],
      ['charge.dispute.funds_reinstated', literal.dispute],
    ] as const) {
      expect(buildEvent(type, object)).toMatchObject({
        type,
        data: { object },
      });
    }
  });
});

describe('POST /mock/objects', () => {
  it('plants every kind, answers it unchanged and replaces it by id', async () => {
    const invoice = {
      id: 'in_p',
      object: 'invoice',
      created: 1_600_000_000,
      status: 'paid',
    };
    const line = {
      id: 'il_p',
      object: 'line_item',
      invoice: 'in_p',
      amount: 4500,
    };
    const payment = {
      ...literal.invoicePayment,
      id: 'inpay_p',
      invoice: 'in_p',
      created: 1,
    };
    payment.payment = { type: 'payment_intent', payment_intent: 'pi_p' };
    const charge = { ...literal.charge, id: 'ch_p', payment_intent: 'pi_p' };
    const refund = {
      ...literal.refund,
      id: 're_p',
      charge: 'ch_p',
      payment_intent: 'pi_p',
    };
    const dispute = { ...literal.dispute, id: 'du_p', charge: 'ch_p' };
    const event = {
      ...literal.refundFailed,
      id: 'evt_p',
      created: 1_600_000_000,
    };
    const all = {
      invoices: [invoice],
      lines: [line],
      invoice_payments: [payment],
      charges: [charge],
      refunds: [refund],
      disputes: [dispute],
      events: [event],
    };
    expect(await control('/mock/objects', all)).toMatchObject({
      invoices: 1,
      events: 1,
    });
    const plain = (o: unknown) => JSON.parse(JSON.stringify(o));
    expect(plain(await stripe.invoices.retrieve('in_p'))).toEqual(invoice);
    expect(plain((await stripe.invoices.listLineItems('in_p')).data)).toEqual([line]);
    expect(plain((await stripe.invoicePayments.list({ invoice: 'in_p' })).data)).toEqual([payment]);
    expect(plain(await stripe.charges.retrieve('ch_p'))).toEqual(charge);
    expect(plain(await stripe.refunds.retrieve('re_p'))).toEqual(refund);
    expect(plain(await stripe.disputes.retrieve('du_p'))).toEqual(dispute);
    const old = await stripe.events.list({ created: { lte: 1_600_000_000 } });
    expect(plain(old.data)).toEqual([event]);

    await control('/mock/objects', { charges: [{ ...charge, amount: 9 }] });
    expect((await stripe.charges.retrieve('ch_p')).amount).toBe(9);
    expect((await call('/mock/objects', { prices: [] })).status).toBe(400);
    expect((await call('/mock/objects', { charges: [{}] })).status).toBe(400);
  });
});
