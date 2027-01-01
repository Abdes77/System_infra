// The stand-in's own `GET /mock/counts`: how many objects it holds that a payment would make, so a
// browser test can see that a way without payment made none.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
import { startStripeMock } from '../server.mjs';

type Mock = Awaited<ReturnType<typeof startStripeMock>>;

let mock: Mock;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
});
afterAll(async () => {
  await mock.close();
});

const counts = async () => (await fetch(`${mock.url}/mock/counts`)).json();

describe('GET /mock/counts', () => {
  it('counts customers, Checkout sessions, subscriptions and invoices', async () => {
    const stripe = createStripeClient({ mockUrl: mock.url });
    expect(await counts()).toEqual({ customers: 0, sessions: 0, subscriptions: 0, invoices: 0 });

    await stripe.customers.create({ email: 'owner@example.test' });
    expect(await counts()).toEqual({ customers: 1, sessions: 0, subscriptions: 0, invoices: 0 });

    const price = (await stripe.prices.list({ lookup_keys: ['standard'], limit: 1 })).data[0];
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: price?.id, quantity: 1 }],
      success_url: 'https://app.erp.test/done',
    });
    expect(await counts()).toEqual({ customers: 1, sessions: 1, subscriptions: 0, invoices: 0 });

    // Paying makes the customer of the session, the subscription and its first invoice.
    await mock.pay(session.id);
    expect(await counts()).toEqual({ customers: 2, sessions: 1, subscriptions: 1, invoices: 1 });

    // A renewal makes an invoice and nothing else, so no two of the four numbers can be mixed up.
    await mock.renew([...mock.state.subscriptions.keys()][0] as string);
    expect(await counts()).toEqual({ customers: 2, sessions: 1, subscriptions: 1, invoices: 2 });
  });
});
