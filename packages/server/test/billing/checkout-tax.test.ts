// Tax in Checkout (step T01CS02): every session asks Stripe to calculate tax, and the stand-in
// of tools/stripe-mock calculates a stand-in tax and refuses what Stripe refuses.

import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { MOCK_TAX_RATE } from '../../../../tools/stripe-mock/server.mjs';
import { checkoutParams, createCheckout } from '../../src/billing/index.ts';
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

const input = {
  signupId: '00000000-0000-4000-8000-000000000001',
  email: 'owner@example.test',
  seats: 3,
  priceId: 'price_x',
  successUrl: 'https://app.erp.test/done',
  cancelUrl: 'https://app.erp.test/cancel',
};
const swedishAddress = {
  line1: 'Drottninggatan 1',
  city: 'Stockholm',
  postal_code: '111 51',
  country: 'SE',
};

/** A session through the Stripe client on the stand-in, for the price of a started signup. */
async function params(extra: Partial<Stripe.Checkout.SessionCreateParams> = {}) {
  const prices = await rig.stripe.prices.list({ active: true, limit: 1 });
  const base = checkoutParams({ ...input, priceId: prices.data[0]?.id as string });
  const { customer_email: _email, ...rest } = base;
  return { ...rest, ...extra } as Stripe.Checkout.SessionCreateParams;
}

async function refusedWith(p: Stripe.Checkout.SessionCreateParams) {
  const error = await rig.stripe.checkout.sessions.create(p).then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(rig.stripe.errors.StripeInvalidRequestError);
  return error as Stripe.errors.StripeInvalidRequestError;
}

describe('checkoutParams', () => {
  it('asks Stripe for tax, tax ids and the billing address, with the email', () => {
    expect(checkoutParams(input)).toEqual({
      mode: 'subscription',
      line_items: [{ price: 'price_x', quantity: 3 }],
      payment_method_collection: 'always',
      client_reference_id: input.signupId,
      customer_email: 'owner@example.test',
      automatic_tax: { enabled: true },
      tax_id_collection: { enabled: true },
      billing_address_collection: 'required',
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      metadata: { signupId: input.signupId },
      subscription_data: { metadata: { signupId: input.signupId } },
    });
  });

  it('carries the customer and customer_update instead of the email', () => {
    const p = checkoutParams({ ...input, customer: 'cus_1' });
    expect(p).toEqual({
      mode: 'subscription',
      line_items: [{ price: 'price_x', quantity: 3 }],
      payment_method_collection: 'always',
      client_reference_id: input.signupId,
      customer: 'cus_1',
      customer_update: { address: 'auto', name: 'auto' },
      automatic_tax: { enabled: true },
      tax_id_collection: { enabled: true },
      billing_address_collection: 'required',
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      metadata: { signupId: input.signupId },
      subscription_data: { metadata: { signupId: input.signupId } },
    });
    expect(p).not.toHaveProperty('customer_email');
  });
});

describe('the stand-in calculates tax', () => {
  it('leaves a session with the three fields on and 25 % tax on the subtotal', async () => {
    const signup = await startSignup(3);
    const checkout = await createCheckout(
      {
        signupId: signup.id,
        seats: 3,
        successUrl: input.successUrl,
        cancelUrl: input.cancelUrl,
      },
      { stripe: rig.stripe },
    );
    const session = await rig.stripe.checkout.sessions.retrieve(checkout.id);
    expect(session.automatic_tax).toMatchObject({ enabled: true, status: 'complete' });
    expect(session.tax_id_collection).toMatchObject({ enabled: true });
    expect(session.billing_address_collection).toBe('required');
    expect(MOCK_TAX_RATE).toBe(0.25);
    const subtotal = session.amount_subtotal as number;
    expect(subtotal).toBeGreaterThan(0);
    expect(session.total_details?.amount_tax).toBe(Math.round(subtotal * 0.25));
    expect(session.amount_total).toBe(subtotal + Math.round(subtotal * 0.25));
    // The fake Checkout page shows the tax and the total that includes it.
    const html = await (await fetch(checkout.url)).text();
    expect(html).toContain('data-slot="tax"');
    expect(html).toContain(`${((session.amount_total as number) / 100).toFixed(2)} `);
  });

  it('gives tax 0 when automatic tax is off', async () => {
    const session = await rig.stripe.checkout.sessions.create(
      await params({ automatic_tax: { enabled: false } }),
    );
    expect(session.automatic_tax.enabled).toBe(false);
    expect(session.total_details?.amount_tax).toBe(0);
    expect(session.amount_total).toBe(session.amount_subtotal);
  });
});

describe('the stand-in refuses what Stripe refuses', () => {
  it('refuses a customer without an address and without customer_update', async () => {
    const customer = await rig.stripe.customers.create({ email: 'a@example.test' });
    const error = await refusedWith(await params({ customer: customer.id }));
    expect(error.message).toMatch(/address/i);
    expect(error.param).toBe('customer');
  });

  it('accepts the same customer with customer_update[address]=auto', async () => {
    const customer = await rig.stripe.customers.create({ email: 'b@example.test' });
    const session = await rig.stripe.checkout.sessions.create(
      await params({
        customer: customer.id,
        customer_update: { address: 'auto', name: 'auto' },
      }),
    );
    expect(session.customer).toBe(customer.id);
    expect(session.total_details?.amount_tax).toBeGreaterThan(0);
  });

  it('accepts a customer created with an address and no customer_update', async () => {
    const customer = await rig.stripe.customers.create({
      email: 'c@example.test',
      address: swedishAddress,
    });
    const session = await rig.stripe.checkout.sessions.create(
      await params({ customer: customer.id }),
    );
    expect(session.customer).toBe(customer.id);
  });

  it('refuses customer together with customer_email', async () => {
    const customer = await rig.stripe.customers.create({ address: swedishAddress });
    const error = await refusedWith(
      await params({ customer: customer.id, customer_email: 'x@example.test' }),
    );
    expect(error.param).toBe('customer_email');
  });

  it('refuses customer_update without customer', async () => {
    const error = await refusedWith(await params({ customer_update: { address: 'auto' } }));
    expect(error.param).toBe('customer_update');
  });

  it('refuses a customer that does not exist', async () => {
    const error = await refusedWith(await params({ customer: 'cus_nobody' }));
    expect(error.message).toContain('No such customer');
  });

  it('accepts a session without a customer: Checkout collects the address', async () => {
    const session = await rig.stripe.checkout.sessions.create({
      ...(await params()),
      customer_email: 'd@example.test',
    });
    expect(session.automatic_tax.enabled).toBe(true);
  });
});

describe('paying with a customer', () => {
  it('uses the customer of the session and enters an address in SE', async () => {
    const customer = await rig.stripe.customers.create({ email: 'e@example.test' });
    const session = await rig.stripe.checkout.sessions.create(
      await params({ customer: customer.id, customer_update: { address: 'auto' } }),
    );
    await fetch(`${rig.mock.url}/checkout/${session.id}/pay`, {
      method: 'POST',
      redirect: 'manual',
    });
    const paid = await rig.stripe.checkout.sessions.retrieve(session.id);
    expect(paid.customer).toBe(customer.id);
    expect(paid.customer_details?.address?.country).toBe('SE');
    expect((await rig.stripe.customers.retrieve(customer.id)) as Stripe.Customer).toMatchObject({
      address: { country: 'SE' },
    });
  });
});
