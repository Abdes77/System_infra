// The stand-in's invoice list, planting, customer balance and idempotency, as the credit logic
// (T11CS03) uses them, through the product's own Stripe client.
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

let mock: Mock;
let stripe: Stripe;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0 });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterAll(async () => {
  await mock.close();
});

const customer = async () => (await stripe.customers.create({ email: 'a@example.test' })).id;

async function plant(body: Record<string, unknown>): Promise<Stripe.Invoice> {
  const res = await fetch(`${mock.url}/mock/invoices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ currency: 'eur', amount_excluding_tax: 1000, ...body }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Stripe.Invoice;
}

describe('GET /v1/invoices', () => {
  it('pages 25 invoices by 10, newest first, with has_more and starting_after', async () => {
    const cus = await customer();
    const base = 1_800_000_000;
    // Planted in a mixed order: the answer is ordered by `created`, not by planting.
    const order = [...Array(25).keys()].sort((a, b) => ((a * 7) % 25) - ((b * 7) % 25));
    for (const i of order) await plant({ customer: cus, created: base + i * 60 });
    const seen: number[] = [];
    let after: string | undefined;
    const sizes: boolean[] = [];
    for (;;) {
      const page = await stripe.invoices.list({ customer: cus, limit: 10, starting_after: after });
      seen.push(...page.data.map((i) => i.created));
      sizes.push(page.has_more);
      if (!page.has_more) break;
      after = page.data.at(-1)?.id;
    }
    expect(seen).toHaveLength(25);
    expect(seen).toEqual([...seen].sort((a, b) => b - a));
    expect(new Set(seen).size).toBe(25);
    expect(sizes).toEqual([true, true, false]);
  });

  it('defaults to 10, refuses a limit above 100, and keeps equal times in reverse order of making', async () => {
    const cus = await customer();
    const made: string[] = [];
    for (let i = 0; i < 12; i++)
      made.push((await plant({ customer: cus, created: 1_700_000_000 })).id);
    const page = await stripe.invoices.list({ customer: cus });
    expect(page.data.map((i) => i.id)).toEqual(made.slice().reverse().slice(0, 10));
    expect(page.has_more).toBe(true);
    await expect(stripe.invoices.list({ customer: cus, limit: 101 })).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('filters by customer, status and created[gte] / created[lt]', async () => {
    const a = await customer();
    const b = await customer();
    await plant({ customer: a, created: 1_900_000_000, status: 'paid' });
    await plant({ customer: a, created: 1_900_001_000, status: 'open' });
    await plant({ customer: a, created: 1_900_002_000, status: 'paid' });
    await plant({ customer: b, created: 1_900_001_500, status: 'paid' });
    const times = async (params: Stripe.InvoiceListParams) =>
      (await stripe.invoices.list(params)).data.map((i) => i.created);
    expect(await times({ customer: a })).toEqual([1_900_002_000, 1_900_001_000, 1_900_000_000]);
    expect(await times({ customer: a, status: 'paid' })).toEqual([1_900_002_000, 1_900_000_000]);
    expect(await times({ customer: a, status: 'open' })).toEqual([1_900_001_000]);
    expect(await times({ customer: a, created: { gte: 1_900_001_000 } })).toEqual([
      1_900_002_000, 1_900_001_000,
    ]);
    expect(await times({ customer: a, created: { lt: 1_900_001_000 } })).toEqual([1_900_000_000]);
    expect(
      await times({ customer: a, created: { gte: 1_900_000_500, lt: 1_900_002_000 } }),
    ).toEqual([1_900_001_000]);
    expect(await times({ customer: b })).toEqual([1_900_001_500]);
  });

  it('answers 404 resource_missing for a customer it does not know', async () => {
    await expect(stripe.invoices.list({ customer: 'cus_nobody' })).rejects.toMatchObject({
      statusCode: 404,
      type: 'StripeInvalidRequestError',
      code: 'resource_missing',
    });
  });
});

describe('POST /mock/invoices', () => {
  it('plants one invoice with one line covering period_days, with the tax split out', async () => {
    const cus = await customer();
    const inv = await plant({
      customer: cus,
      currency: 'SEK',
      amount_excluding_tax: 10_000,
      tax: 2_500,
      created: 1_800_000_000,
      period_days: 28,
    });
    expect(inv).toMatchObject({
      customer: cus,
      currency: 'sek',
      status: 'paid',
      created: 1_800_000_000,
      total: 12_500,
      total_excluding_tax: 10_000,
      amount_paid: 12_500,
      amount_due: 12_500,
    });
    expect(inv.total_taxes?.map((t) => t.amount)).toEqual([2_500]);
    expect(inv.lines.data).toHaveLength(1);
    expect(inv.lines.data[0]?.period).toEqual({
      start: 1_800_000_000,
      end: 1_800_000_000 + 28 * 86_400,
    });
    const listed = await stripe.invoices.list({ customer: cus });
    expect(listed.data[0]?.id).toBe(inv.id);
  });

  it('defaults to now, 30 days, no tax; an open invoice is unpaid; unknown customers 404', async () => {
    const cus = await customer();
    const before = Math.floor(Date.now() / 1000);
    const inv = await plant({ customer: cus, status: 'open' });
    expect(inv.created).toBeGreaterThanOrEqual(before);
    expect(inv.lines.data[0]?.period.end - inv.lines.data[0]?.period.start).toBe(30 * 86_400);
    expect(inv).toMatchObject({
      total: 1000,
      total_taxes: [],
      amount_paid: 0,
      amount_remaining: 1000,
    });
    const res = await fetch(`${mock.url}/mock/invoices`, {
      method: 'POST',
      body: JSON.stringify({ customer: 'cus_nobody', currency: 'eur', amount_excluding_tax: 1 }),
    });
    expect(res.status).toBe(404);
  });
});

describe('customer balance transactions', () => {
  it('moves the balance, fixes the currency and lists newest first', async () => {
    const cus = await customer();
    expect(await stripe.customers.retrieve(cus)).toMatchObject({ balance: 0, currency: null });
    const first = await stripe.customers.createBalanceTransaction(cus, {
      amount: -500,
      currency: 'eur',
      description: 'Service credit 2026-11',
      metadata: { tenantId: 't1', month: '2026-11' },
    });
    expect(first).toMatchObject({
      object: 'customer_balance_transaction',
      amount: -500,
      currency: 'eur',
      description: 'Service credit 2026-11',
      metadata: { tenantId: 't1', month: '2026-11' },
      ending_balance: -500,
    });
    expect(first.id).toMatch(/^cbtxn_/);
    const second = await stripe.customers.createBalanceTransaction(cus, {
      amount: -250,
      currency: 'eur',
    });
    expect(second.ending_balance).toBe(-750);
    expect(await stripe.customers.retrieve(cus)).toMatchObject({ balance: -750, currency: 'eur' });
    await expect(
      stripe.customers.createBalanceTransaction(cus, { amount: -1, currency: 'usd' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(await stripe.customers.retrieve(cus)).toMatchObject({ balance: -750 });
    const list = await stripe.customers.listBalanceTransactions(cus, { limit: 1 });
    expect(list.data.map((t) => t.id)).toEqual([second.id]);
    expect(list.has_more).toBe(true);
    const rest = await stripe.customers.listBalanceTransactions(cus, { starting_after: second.id });
    expect(rest.data.map((t) => t.id)).toEqual([first.id]);
    expect(rest.has_more).toBe(false);
  });

  it('replays an idempotent request once and refuses the key with another amount', async () => {
    const cus = await customer();
    const params = { amount: -400, currency: 'eur', description: 'Service credit 2026-11' };
    const one = await stripe.customers.createBalanceTransaction(cus, params, {
      idempotencyKey: 'credit-1',
    });
    const again = await stripe.customers.createBalanceTransaction(cus, params, {
      idempotencyKey: 'credit-1',
    });
    expect(again).toEqual(one);
    expect(await stripe.customers.retrieve(cus)).toMatchObject({ balance: -400 });
    expect((await stripe.customers.listBalanceTransactions(cus)).data).toHaveLength(1);
    await expect(
      stripe.customers.createBalanceTransaction(
        cus,
        { ...params, amount: -999 },
        { idempotencyKey: 'credit-1' },
      ),
    ).rejects.toMatchObject({ statusCode: 400, type: 'StripeIdempotencyError' });
    expect(await stripe.customers.retrieve(cus)).toMatchObject({ balance: -400 });
  });

  it('answers 404 resource_missing for an unknown customer', async () => {
    await expect(
      stripe.customers.createBalanceTransaction('cus_nobody', { amount: 1, currency: 'eur' }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'resource_missing' });
  });
});

describe('invoices of "Pay" and renewals', () => {
  async function subscribed() {
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: [...mock.state.prices.keys()][0] as string, quantity: 3 }],
      success_url: 'http://localhost/ok',
      customer_email: 'owner@example.test',
    });
    await mock.pay(session.id);
    const done = mock.state.sessions.get(session.id);
    return { customer: done.customer as string, subscription: done.subscription as string };
  }

  it('keeps the invoice of "Pay" with total_excluding_tax', async () => {
    const { customer: cus } = await subscribed();
    const list = await stripe.invoices.list({ customer: cus });
    expect(list.data).toHaveLength(1);
    expect(list.data[0]).toMatchObject({
      status: 'paid',
      total: 4500,
      total_excluding_tax: 4500,
      total_taxes: [],
    });
  });

  it('a renewal uses a negative balance: starting_balance, amount_due, ending_balance', async () => {
    const { customer: cus, subscription } = await subscribed();
    await stripe.customers.createBalanceTransaction(cus, { amount: -1500, currency: 'eur' });
    const invoice = await mock.renew(subscription, 'paid');
    expect(invoice).toMatchObject({
      total: 4500,
      starting_balance: -1500,
      ending_balance: 0,
      amount_due: 3000,
      amount_paid: 3000,
    });
    expect(await stripe.customers.retrieve(cus)).toMatchObject({ balance: 0 });
    expect((await stripe.invoices.list({ customer: cus })).data).toHaveLength(2);

    // A credit above the invoice leaves the rest on the balance and never goes below 0 due.
    await stripe.customers.createBalanceTransaction(cus, { amount: -10_000, currency: 'eur' });
    const next = await mock.renew(subscription, 'paid');
    expect(next).toMatchObject({
      starting_balance: -10_000,
      ending_balance: -5500,
      amount_due: 0,
      amount_paid: 0,
    });
    expect(await stripe.customers.retrieve(cus)).toMatchObject({ balance: -5500 });
  });

  it('a renewal with balance 0 is the invoice it was before', async () => {
    const { subscription } = await subscribed();
    const invoice = await mock.renew(subscription, 'paid');
    expect(invoice).toMatchObject({
      total: 4500,
      amount_due: 4500,
      amount_paid: 4500,
      amount_remaining: 0,
      total_excluding_tax: 4500,
    });
    expect(invoice).not.toHaveProperty('starting_balance');
    expect(invoice).not.toHaveProperty('ending_balance');
    const failed = await mock.renew(subscription, 'failed');
    expect(failed).toMatchObject({ amount_due: 4500, amount_paid: 0, amount_remaining: 4500 });
  });
});
