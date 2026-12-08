// Talks to Stripe in test mode. Run with `pnpm test:live stripe`; skipped without
// STRIPE_SECRET_KEY, and refused with a key that is not a test-mode key (`sk_test_`). It creates
// its own product and per-seat price, a Checkout session for that price with the product's
// parameters (`checkoutParams`), reads the session back, and archives the product. Stripe Tax and
// a Swedish registration must be on in the test account (Dashboard, Tax: settings and
// registrations): the session is built for a customer with an address in Sweden and must carry a
// tax line, `total_details.amount_tax` above 0. The price is exclusive of tax.
import { newId } from '@erp/db/id';
import type Stripe from 'stripe';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkoutParams, createStripeClient } from '../../src/billing/index.ts';

const key = process.env.STRIPE_SECRET_KEY ?? '';

describe.skipIf(!key)('live Stripe (test mode)', () => {
  let stripe: Stripe;
  beforeAll(() => {
    if (!key.startsWith('sk_test_')) {
      throw new Error('stripe.live: refusing to run with a key that is not a test key (sk_test_)');
    }
    stripe = createStripeClient({ key });
  });

  it('creates a per-seat price and a Checkout session for it, then archives them', async () => {
    const run = newId();
    let customerId: string | undefined;
    const product = await stripe.products.create({
      name: `ERP live check ${run}`,
      metadata: { erpLiveCheck: run },
    });
    try {
      const price = await stripe.prices.create({
        product: product.id,
        currency: 'eur',
        unit_amount: 1500,
        tax_behavior: 'exclusive',
        recurring: { interval: 'month', usage_type: 'licensed' },
        metadata: { erpLiveCheck: run },
      });
      const signupId = newId();
      const customer = await stripe.customers.create({
        email: 'live-check@example.com',
        address: {
          line1: 'Drottninggatan 1',
          city: 'Stockholm',
          postal_code: '111 51',
          country: 'SE',
        },
        metadata: { erpLiveCheck: run },
      });
      customerId = customer.id;
      const created = await stripe.checkout.sessions.create(
        checkoutParams({
          signupId,
          customer: customer.id,
          email: 'live-check@example.com',
          seats: 3,
          priceId: price.id,
          successUrl: 'https://example.com/signup/done?session={CHECKOUT_SESSION_ID}',
          cancelUrl: 'https://example.com/signup?cancelled=1',
        }),
      );
      expect(created.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
      const session = await stripe.checkout.sessions.retrieve(created.id, {
        expand: ['line_items'],
      });
      expect(session).toMatchObject({
        mode: 'subscription',
        status: 'open',
        client_reference_id: signupId,
        metadata: { signupId },
        livemode: false,
        billing_address_collection: 'required',
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
      });
      expect(session.total_details?.amount_tax).toBeGreaterThan(0);
      expect(session.line_items?.data.map((l) => [l.price?.id, l.quantity])).toEqual([
        [price.id, 3],
      ]);
      await stripe.checkout.sessions.expire(created.id);
      await stripe.prices.update(price.id, { active: false });
    } finally {
      if (customerId) await stripe.customers.del(customerId);
      await stripe.products.update(product.id, { active: false });
    }
    expect((await stripe.products.retrieve(product.id)).active).toBe(false);
  });
});
