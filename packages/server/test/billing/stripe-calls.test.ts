// The Stripe calls of a plan or seat change, its preview, a cancellation and a Checkout with
// trial days (T06BS05), each against the stand-in of tools/stripe-mock through the billing rig,
// whose webhooks reach the whole app.

import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  BillingError,
  cancelSubscription,
  checkoutParams,
  createCheckout,
  createStripeClient,
  previewChange,
  updateSubscription,
} from '../../src/billing/index.ts';
import { type BillingRig, billingRig, ensureStandardPlan, startSignup } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
beforeAll(async () => {
  rig = await billingRig();
  await ensureStandardPlan();
});
afterAll(async () => {
  await rig?.close();
});

const DAY = 86_400;
const urls = { successUrl: 'https://app.erp.test/done', cancelUrl: 'https://app.erp.test/no' };

/** A signup paid through Checkout (with `trialDays` when given): its subscription. */
async function subscribed(seats = 3, trialDays?: number): Promise<Stripe.Subscription> {
  const signup = await startSignup(seats);
  const { id } = await createCheckout(
    { signupId: signup.id, seats, ...urls, ...(trialDays === undefined ? {} : { trialDays }) },
    { stripe: rig.stripe },
  );
  await rig.mock.pay(id);
  const session = await rig.stripe.checkout.sessions.retrieve(id);
  return rig.stripe.subscriptions.retrieve(session.subscription as string);
}

const itemOf = (sub: Stripe.Subscription) => sub.items.data[0] as Stripe.SubscriptionItem;
const half = (sub: Stripe.Subscription) =>
  (itemOf(sub).current_period_start + itemOf(sub).current_period_end) / 2;
const eventsSince = (n: number) => rig.mock.state.events.slice(n);
const deps = () => ({ stripe: rig.stripe });

async function addPrice(lookup_key: string, unit_amount: number): Promise<Stripe.Price> {
  const res = await fetch(`${rig.mock.url}/mock/prices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lookup_key, unit_amount }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as Stripe.Price;
}

describe('updateSubscription', () => {
  it('an increase with always_invoice is invoiced at once', async () => {
    const sub = await subscribed(3);
    const item = itemOf(sub);
    const n = rig.mock.state.events.length;
    const updated = await updateSubscription(
      {
        subscriptionId: sub.id,
        itemId: item.id,
        priceId: item.price.id,
        quantity: 5,
        prorationBehavior: 'always_invoice',
        prorationDate: half(sub),
      },
      deps(),
    );
    expect(itemOf(updated).quantity).toBe(5);
    expect(updated.latest_invoice).not.toBe(sub.latest_invoice);
    expect(rig.mock.state.invoices.get(updated.latest_invoice as string)?.amount_due).toBe(1500);
    expect(eventsSince(n).map((e) => [e.type, e.status])).toEqual([
      ['customer.subscription.updated', 200],
      ['invoice.paid', 200],
    ]);
  });

  it('a decrease with create_prorations is credited on the next invoice, and a new price is taken', async () => {
    const lower = await addPrice('calls-lower', 1000);
    const sub = await subscribed(3);
    const invoices = rig.mock.state.invoices.size;
    const n = rig.mock.state.events.length;
    const updated = await updateSubscription(
      {
        subscriptionId: sub.id,
        itemId: itemOf(sub).id,
        priceId: lower.id,
        quantity: 2,
        prorationBehavior: 'create_prorations',
        prorationDate: half(sub),
      },
      deps(),
    );
    expect(itemOf(updated)).toMatchObject({ quantity: 2, price: { id: lower.id } });
    expect(rig.mock.state.invoices.size).toBe(invoices);
    expect(eventsSince(n).map((e) => e.type)).toEqual(['customer.subscription.updated']);
    // The renewal: 2000, less the credit (2250 unused - 1000 remaining = 1250).
    const renewal = await rig.mock.renew(sub.id, 'paid');
    expect(renewal.amount_due).toBe(750);
  });
});

describe('previewChange', () => {
  it('an increase: the net proration now, the new period next', async () => {
    const sub = await subscribed(3);
    const item = itemOf(sub);
    const invoices = rig.mock.state.invoices.size;
    const at = half(sub);
    const preview = await previewChange(
      {
        customerId: sub.customer as string,
        subscriptionId: sub.id,
        itemId: item.id,
        priceId: item.price.id,
        quantity: 5,
        prorationDate: at,
      },
      deps(),
    );
    expect(preview).toEqual({
      dueNow: { amount: 1500, currency: 'eur' },
      next: { amount: 7500, currency: 'eur', at: item.current_period_end },
      prorationDate: at,
    });
    expect(rig.mock.state.invoices.size).toBe(invoices);
  });

  it('a decrease: nothing now, the credit off the next invoice; the date defaults to now', async () => {
    const sub = await subscribed(4);
    const item = itemOf(sub);
    const before = Math.floor(Date.now() / 1000);
    const preview = await previewChange(
      {
        customerId: sub.customer as string,
        subscriptionId: sub.id,
        itemId: item.id,
        priceId: item.price.id,
        quantity: 2,
      },
      deps(),
    );
    expect(preview.prorationDate).toBeGreaterThanOrEqual(before);
    expect(preview.dueNow).toEqual({ amount: 0, currency: 'eur' });
    // Almost the whole period is left: about 3000 credit off the next 3000.
    expect(preview.next.amount).toBeLessThanOrEqual(10);
    expect(preview.next.at).toBe(item.current_period_end);
  });
});

describe('cancelSubscription', () => {
  it('answers cancelled, already_cancelled and not_found', async () => {
    const sub = await subscribed(2);
    const n = rig.mock.state.events.length;
    expect(await cancelSubscription(sub.id, deps())).toBe('cancelled');
    expect(eventsSince(n).map((e) => [e.type, e.status])).toEqual([
      ['customer.subscription.deleted', 200],
    ]);
    expect((await rig.stripe.subscriptions.retrieve(sub.id)).status).toBe('canceled');
    expect(await cancelSubscription(sub.id, deps())).toBe('already_cancelled');
    expect(await cancelSubscription('sub_unknown', deps())).toBe('not_found');
    expect(eventsSince(n)).toHaveLength(1);
  });

  it('throws any other failure', async () => {
    // Nothing listens on port 1: a connection error is neither answer of Stripe.
    const broken = createStripeClient({ mockUrl: 'http://127.0.0.1:1' });
    await expect(cancelSubscription('sub_x', { stripe: broken })).rejects.toThrow();
  });
});

describe('Checkout with trial days', () => {
  it('checkoutParams sets subscription_data.trial_period_days only when given', () => {
    const input = { signupId: 's', email: 'a@example.test', seats: 1, priceId: 'p', ...urls };
    expect(checkoutParams(input).subscription_data).toEqual({ metadata: { signupId: 's' } });
    expect(checkoutParams({ ...input, trialDays: 14 }).subscription_data).toEqual({
      metadata: { signupId: 's' },
      trial_period_days: 14,
    });
  });

  it('refuses trial days outside 1 to 730', async () => {
    const signup = await startSignup(1);
    for (const trialDays of [0, 731, 1.5]) {
      await expect(
        createCheckout({ signupId: signup.id, seats: 1, ...urls, trialDays }, deps()),
      ).rejects.toEqual(new BillingError('invalid_trial'));
    }
  });

  it('gives a trialing subscription, and its end paid or failed sends its events', async () => {
    const paid = await subscribed(3, 14);
    expect(paid.status).toBe('trialing');
    expect(paid.trial_end).toBe((paid.trial_start as number) + 14 * DAY);
    expect(rig.mock.state.invoices.get(paid.latest_invoice as string)?.amount_due).toBe(0);

    let n = rig.mock.state.events.length;
    const ended = await rig.mock.endTrial(paid.id, 'paid');
    expect(ended.subscription.status).toBe('active');
    expect(eventsSince(n).map((e) => [e.type, e.status])).toEqual([
      ['invoice.paid', 200],
      ['customer.subscription.updated', 200],
    ]);

    const failed = await subscribed(2, 7);
    n = rig.mock.state.events.length;
    const res = await fetch(`${rig.mock.url}/mock/subscriptions/${failed.id}/trial-end`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outcome: 'failed' }),
    });
    expect(res.status).toBe(200);
    expect((await rig.stripe.subscriptions.retrieve(failed.id)).status).toBe('past_due');
    expect(eventsSince(n).map((e) => [e.type, e.status])).toEqual([
      ['invoice.payment_failed', 200],
      ['customer.subscription.updated', 200],
    ]);
  });
});
