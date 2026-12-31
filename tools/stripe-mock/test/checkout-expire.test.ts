// The stand-in's expire route of Checkout sessions (TUI08S12a), through the product's own Stripe
// client: an open session becomes expired, one that is not open is refused, and nobody can pay an
// expired one.
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
import { startStripeMock } from '../server.mjs';

type Mock = Awaited<ReturnType<typeof startStripeMock>>;

let mock: Mock;
let stripe: Stripe;

beforeAll(async () => {
  mock = await startStripeMock({ port: 0, deliver: async () => ({ status: 200 }) });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterAll(async () => {
  await mock.close();
});

async function openSession(
  more: Partial<Stripe.Checkout.SessionCreateParams> = {},
): Promise<Stripe.Checkout.Session> {
  const price = (await stripe.prices.list({ lookup_keys: ['standard'], limit: 1 })).data[0];
  return stripe.checkout.sessions.create({
    mode: 'subscription',
    line_items: [{ price: price?.id, quantity: 1 }],
    customer_email: 'owner@example.test',
    success_url: 'https://app.erp.test/done',
    ...more,
  });
}
const page = (id: string, action = '') =>
  fetch(`${mock.url}/checkout/${id}${action}`, {
    method: action ? 'POST' : 'GET',
    redirect: 'manual',
  });

describe('POST /v1/checkout/sessions/:id/expire', () => {
  it('expires an open session: it has no address any more and cannot be paid', async () => {
    const open = await openSession();
    expect(open).toMatchObject({ status: 'open', url: expect.stringContaining(open.id) });
    const expired = await stripe.checkout.sessions.expire(open.id);
    expect(expired).toMatchObject({ id: open.id, status: 'expired', url: null });
    expect(await stripe.checkout.sessions.retrieve(open.id)).toMatchObject({
      status: 'expired',
      url: null,
      subscription: null,
    });

    const shown = await page(open.id);
    expect(shown.status).toBe(200);
    const text = await shown.text();
    expect(text).toContain('has expired');
    expect(text).not.toContain('<button');
    expect((await page(open.id, '/pay')).status).toBe(400);
    await expect(mock.pay(open.id)).rejects.toThrow('expired');
    expect(mock.state.subscriptions.size).toBe(0);
  });

  it('refuses a session that is not open, and an unknown one', async () => {
    const expired = await openSession();
    await stripe.checkout.sessions.expire(expired.id);
    const paid = await openSession();
    await mock.pay(paid.id);
    for (const [id, status] of [
      [expired.id, 'expired'],
      [paid.id, 'complete'],
    ] as const) {
      await expect(stripe.checkout.sessions.expire(id)).rejects.toMatchObject({
        statusCode: 400,
        type: 'StripeInvalidRequestError',
        message: expect.stringContaining(`has a status of \`${status}\``),
      });
      expect((await stripe.checkout.sessions.retrieve(id)).status).toBe(status);
    }
    await expect(stripe.checkout.sessions.expire('cs_test_none')).rejects.toMatchObject({
      statusCode: 404,
      code: 'resource_missing',
    });
  });

  it('takes an `expires_at` of 30 minutes to 24 hours; a session past it is expired', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect((await openSession()).expires_at).toBeGreaterThanOrEqual(now + 86_400);
    for (const left of [20 * 60, 25 * 60 * 60]) {
      await expect(openSession({ expires_at: now + left })).rejects.toMatchObject({
        statusCode: 400,
        param: 'expires_at',
      });
    }
    const short = await openSession({ expires_at: now + 40 * 60 });
    expect(short).toMatchObject({ status: 'open', expires_at: now + 40 * 60 });
    Object.assign(mock.state.sessions.get(short.id) ?? {}, { expires_at: now - 1 });
    expect(await (await page(short.id)).text()).toContain('has expired');
    expect((await page(short.id, '/pay')).status).toBe(400);
    expect(await stripe.checkout.sessions.retrieve(short.id)).toMatchObject({
      status: 'expired',
      url: null,
    });
  });
});
