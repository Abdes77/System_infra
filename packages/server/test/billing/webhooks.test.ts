// Billing (step S064): Checkout against the Stripe stand-in, each webhook fixture, signatures,
// once-only processing and the seat limit from the subscription quantity.
import { platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { billingChanges, createCheckout } from '../../src/billing/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  ensureStandardPlan,
  fixture,
  recorded,
  signature,
  startSignup,
  subscriptionsOf,
} from './support.ts';

let rig: BillingRig;
const urls = { successUrl: 'https://app.erp.test/signup/done?session={CHECKOUT_SESSION_ID}' };
const cancelUrl = 'https://app.erp.test/signup?cancelled=1';
const seatsOf = async (tenantId: string) => (await runtimeReader().get(tenantId))?.limits.seats;

beforeAll(async () => {
  await ensureStandardPlan();
  rig = await billingRig();
});
afterAll(async () => {
  await rig?.close();
});

/** A signup paid through the stand-in's Checkout page: its tenant and subscription. */
async function paidSignup(seats = 3) {
  const signup = await startSignup(seats);
  const checkout = await createCheckout(
    { signupId: signup.id, seats, ...urls, cancelUrl },
    { stripe: rig.stripe },
  );
  const id = checkout.url.split('/').at(-1) as string;
  await fetch(`${rig.mock.url}/checkout/${id}/pay`, { method: 'POST', redirect: 'manual' });
  const after = await platformApi().signup_get(signup.id);
  const sub = rig.mock.state.sessions.get(id)?.subscription as string;
  return { signup, tenantId: after?.tenantId as string, sub, sessionId: id };
}

async function pastDueOf(tenantId: string): Promise<Date | null> {
  return (await platformApi().tenant_runtime(tenantId))?.pastDueSince ?? null;
}

describe('Checkout through the stand-in', () => {
  it('creates a session for the per-seat price with quantity = seats and no trial', async () => {
    const signup = await startSignup(4);
    const checkout = await createCheckout(
      { signupId: signup.id, seats: 4, ...urls, cancelUrl },
      { stripe: rig.stripe },
    );
    expect(checkout.url).toBe(`${rig.mock.publicUrl}/checkout/${checkout.id}`);
    const session = await rig.stripe.checkout.sessions.retrieve(checkout.id, {
      expand: ['line_items'],
    });
    expect(session).toMatchObject({
      mode: 'subscription',
      client_reference_id: signup.id,
      customer_email: signup.email,
      metadata: { signupId: signup.id },
      payment_method_collection: 'always',
      status: 'open',
    });
    expect(session.line_items?.data).toMatchObject([
      { quantity: 4, price: { lookup_key: 'standard', recurring: { interval: 'month' } } },
    ]);
    const stored = rig.mock.state.sessions.get(checkout.id);
    expect(stored?._subscription_metadata).toEqual({ signupId: signup.id });
    expect(JSON.stringify(stored)).not.toContain('trial');
  });

  it('shows a Checkout page with "Pay" and "Fail"', async () => {
    const signup = await startSignup();
    const { url } = await createCheckout(
      { signupId: signup.id, seats: 1, ...urls, cancelUrl },
      { stripe: rig.stripe },
    );
    const page = await (await fetch(url.replace(rig.mock.publicUrl, rig.mock.url))).text();
    expect(page).toContain('>Pay</button>');
    expect(page).toContain('>Fail</button>');
  });

  it('refuses an unknown signup and a seat count below one', async () => {
    const signup = await startSignup();
    await expect(
      createCheckout({ signupId: signup.id, seats: 0, ...urls, cancelUrl }, { stripe: rig.stripe }),
    ).rejects.toMatchObject({ reason: 'invalid_seats' });
    await expect(
      createCheckout(
        { signupId: crypto.randomUUID(), seats: 1, ...urls, cancelUrl },
        { stripe: rig.stripe },
      ),
    ).rejects.toMatchObject({ reason: 'signup_not_found' });
  });

  it('"Pay" sends signed webhooks: the signup is paid, onPaid runs, the seats are kept', async () => {
    const before = rig.mock.state.events.length;
    const { signup, tenantId, sub, sessionId } = await paidSignup(3);
    const sent = rig.mock.state.events.slice(before);
    expect(sent.map((e) => [e.type, e.status])).toEqual([
      ['customer.subscription.created', 200],
      ['invoice.paid', 200],
      ['checkout.session.completed', 200],
    ]);
    expect(rig.paid.filter((id) => id === signup.id)).toHaveLength(1);
    expect((await platformApi().signup_get(signup.id))?.status).toBe('provisioned');
    expect(tenantId).toBeTruthy();
    const session = rig.mock.state.sessions.get(sessionId);
    expect(await subscriptionsOf(tenantId)).toEqual([
      {
        stripe_subscription_id: sub,
        stripe_customer_id: session?.customer,
        status: 'active',
        seats: 3,
        plan: 'standard',
      },
    ]);
    const [org] = await withConn('migrator', 'platform', (c) =>
      c.query('select stripe_customer_id from auth.organization where id = $1::uuid', [tenantId]),
    );
    expect(org?.stripe_customer_id).toBe(session?.customer);
    expect(await seatsOf(tenantId)).toBe(3);
  });

  it('"Fail" returns to the cancel URL, sends nothing and leaves the signup started', async () => {
    const signup = await startSignup();
    const { id } = await createCheckout(
      { signupId: signup.id, seats: 2, ...urls, cancelUrl },
      { stripe: rig.stripe },
    );
    const before = rig.mock.state.events.length;
    const res = await fetch(`${rig.mock.url}/checkout/${id}/fail`, {
      method: 'POST',
      redirect: 'manual',
    });
    expect([res.status, res.headers.get('location')]).toEqual([303, cancelUrl]);
    expect(rig.mock.state.events.length).toBe(before);
    expect((await platformApi().signup_get(signup.id))?.status).toBe('started');
  });
});

/**
 * The recorded event as the payment of the signup's own page: our server wrote the signup on it and
 * stored it, without which a payment makes no workspace (test/billing/signup-purchase.test.ts).
 */
async function paidPageOf(signupId: string) {
  const event = fixture('checkout.session.completed');
  event.id = `evt_${crypto.randomUUID()}`;
  Object.assign(event.data.object, {
    client_reference_id: signupId,
    metadata: { signupId },
    subscription: null,
  });
  const { id } = event.data.object as { id: string };
  expect(await platformApi().signup_checkout_store(signupId, 0, id, 'a'.repeat(64))).toBe(true);
  return event;
}

describe('each webhook fixture', () => {
  it('checkout.session.completed marks its signup paid and calls onPaid', async () => {
    const signup = await startSignup();
    const event = await paidPageOf(signup.id);
    const res = await rig.post(event);
    expect([res.status, await res.json()]).toEqual([200, { received: true, processed: true }]);
    expect(rig.paid).toContain(signup.id);
    expect((await platformApi().signup_get(signup.id))?.status).toBe('provisioned');
  });

  it('checkout.session.completed without payment yet (a delayed method) marks nothing paid', async () => {
    const signup = await startSignup();
    const event = await paidPageOf(signup.id);
    Object.assign(event.data.object, { payment_status: 'unpaid' });
    const res = await rig.post(event);
    expect(res.status).toBe(200);
    expect(rig.paid).not.toContain(signup.id);
    expect((await platformApi().signup_get(signup.id))?.status).toBe('started');
    // The delayed payment arrives: Stripe sends checkout.session.async_payment_succeeded.
    const succeeded = {
      ...event,
      id: `evt_${crypto.randomUUID()}`,
      type: 'checkout.session.async_payment_succeeded',
      data: { object: { ...event.data.object, payment_status: 'paid' } },
    };
    const after = await rig.post(succeeded);
    expect([after.status, await after.json()]).toEqual([200, { received: true, processed: true }]);
    expect(rig.paid).toContain(signup.id);
    expect((await platformApi().signup_get(signup.id))?.status).toBe('provisioned');
  });

  it('invoice.payment_failed starts the non-payment clock at the event time', async () => {
    const { tenantId, sub } = await paidSignup();
    const event = fixture('invoice.payment_failed');
    event.id = `evt_${crypto.randomUUID()}`;
    event.data.object.parent.subscription_details.subscription = sub;
    const res = await rig.post(event);
    expect(res.status).toBe(200);
    expect(await pastDueOf(tenantId)).toEqual(new Date(event.created * 1000));
  });

  it('invoice.paid clears the clock', async () => {
    const { tenantId, sub } = await paidSignup();
    await platformApi('migrator').billing_set_past_due(tenantId, new Date(Date.now() - 86_400_000));
    const event = fixture('invoice.paid');
    event.id = `evt_${crypto.randomUUID()}`;
    event.data.object.parent.subscription_details.subscription = sub;
    expect((await rig.post(event)).status).toBe(200);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  it('customer.subscription.updated changes the seat count', async () => {
    const { tenantId, sub } = await paidSignup(3);
    // Stripe has the five seats of the event, which it made now; its own event does not reach us.
    await rig.hold(() => rig.mock.setQuantity(sub, 5));
    const event = fixture('customer.subscription.updated');
    event.id = `evt_${crypto.randomUUID()}`;
    event.created = Math.floor(Date.now() / 1000);
    event.data.object.id = sub;
    event.data.object.metadata = {};
    event.data.object.customer = rig.mock.state.subscriptions.get(sub)?.customer;
    expect((await rig.post(event)).status).toBe(200);
    expect((await subscriptionsOf(tenantId))[0]?.seats).toBe(5);
    expect(await seatsOf(tenantId)).toBe(5);
  });

  it('customer.subscription.updated from before the attach, against what Stripe says, changes nothing', async () => {
    const { tenantId, sub } = await paidSignup(3);
    // As the fixture was recorded: five seats, a year before this subscription was attached.
    const event = fixture('customer.subscription.updated');
    event.id = `evt_${crypto.randomUUID()}`;
    event.data.object.id = sub;
    event.data.object.metadata = {};
    event.data.object.customer = rig.mock.state.subscriptions.get(sub)?.customer;
    expect((await rig.post(event)).status).toBe(200);
    expect((await subscriptionsOf(tenantId))[0]?.seats).toBe(3);
    expect(await seatsOf(tenantId)).toBe(3);
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select outcome from platform.billing_events where event_id = $1', [event.id]),
    );
    expect(rows).toEqual([{ outcome: 'older' }]);
  });

  it('customer.subscription.deleted ends the seats of the subscription', async () => {
    const { tenantId, sub } = await paidSignup(3);
    const event = fixture('customer.subscription.deleted');
    event.id = `evt_${crypto.randomUUID()}`;
    event.data.object.id = sub;
    expect((await rig.post(event)).status).toBe(200);
    expect((await subscriptionsOf(tenantId))[0]?.status).toBe('canceled');
    expect(await seatsOf(tenantId)).toBeUndefined();
  });

  it('customer.subscription.created is accepted and changes nothing', async () => {
    const event = fixture('customer.subscription.created');
    event.id = `evt_${crypto.randomUUID()}`;
    const res = await rig.post(event);
    expect([res.status, await res.json()]).toEqual([200, { received: true, processed: false }]);
    expect(await recorded(event.id)).toBe(false);
  });
});

describe('signatures', () => {
  it('a webhook with a bad, missing or stale signature is refused and changes nothing', async () => {
    const signup = await startSignup();
    const event = fixture('checkout.session.completed');
    event.id = `evt_${crypto.randomUUID()}`;
    Object.assign(event.data.object, { client_reference_id: signup.id, subscription: null });
    const payload = JSON.stringify(event);
    const json = { 'content-type': 'application/json' };
    const attempts = [
      rig.post(event, 'whsec_not_the_secret'),
      rig.deliver(payload, json),
      rig.deliver(payload, {
        ...json,
        'stripe-signature': signature(
          payload,
          rig.mock.secret,
          Math.floor(Date.now() / 1000) - 3600,
        ),
      }),
      rig.deliver(payload.replace(signup.id, crypto.randomUUID()), {
        ...json,
        'stripe-signature': signature(payload, rig.mock.secret),
      }),
    ];
    const statuses = await Promise.all(attempts.map(async (a) => (await a).status));
    expect(statuses).toEqual([400, 400, 400, 400]);
    expect(await recorded(event.id)).toBe(false);
    expect((await platformApi().signup_get(signup.id))?.status).toBe('started');
    expect(rig.paid).not.toContain(signup.id);
  });

  it('the webhook is the only reachable route of the Stripe plugin', async () => {
    for (const [method, path] of [
      ['POST', '/subscription/upgrade'],
      ['POST', '/subscription/billing-portal'],
      ['GET', '/subscription/list'],
      ['POST', '/subscription/cancel'],
    ] as const) {
      const res = await rig.app.fetch(
        new Request(`https://app.erp.test/api/auth${path}`, {
          method,
          ...(method === 'POST'
            ? { body: '{}', headers: { 'content-type': 'application/json' } }
            : {}),
        }),
      );
      expect([path, res.status]).toEqual([path, 404]);
    }
  });
});

describe('once-only processing', () => {
  it('a repeated event changes nothing', async () => {
    const { tenantId, sub } = await paidSignup();
    const failed = fixture('invoice.payment_failed');
    failed.id = `evt_${crypto.randomUUID()}`;
    failed.data.object.parent.subscription_details.subscription = sub;
    const paid = buildEvent('invoice.paid', {
      ...fixture('invoice.paid').data.object,
      parent: { type: 'subscription_details', subscription_details: { subscription: sub } },
    });
    expect((await rig.post(failed)).status).toBe(200);
    expect(await pastDueOf(tenantId)).not.toBeNull();
    expect((await rig.post(paid)).status).toBe(200);
    expect(await pastDueOf(tenantId)).toBeNull();
    // The failure is delivered again (Stripe retries): already processed, so nothing changes.
    const again = await rig.post(failed);
    expect([again.status, await again.json()]).toEqual([200, { received: true, processed: false }]);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  it('a repeated paid Checkout calls onPaid once', async () => {
    const signup = await startSignup();
    const event = await paidPageOf(signup.id);
    for (let i = 0; i < 3; i++) expect((await rig.post(event)).status).toBe(200);
    expect(rig.paid.filter((id) => id === signup.id)).toHaveLength(1);
  });

  it('a repeated seat change does not undo a later one', async () => {
    const { tenantId, sub } = await paidSignup(2);
    await rig.mock.setQuantity(sub, 6);
    const first = rig.mock.state.events.at(-1);
    await rig.mock.setQuantity(sub, 4);
    expect(await seatsOf(tenantId)).toBe(4);
    const earlier = buildEvent('customer.subscription.updated', {
      ...rig.mock.state.subscriptions.get(sub),
      items: {
        object: 'list',
        data: [{ ...rig.mock.state.subscriptions.get(sub)?.items.data[0], quantity: 6 }],
      },
    });
    earlier.id = first?.id as string;
    const res = await rig.post(earlier);
    expect([res.status, await res.json()]).toEqual([200, { received: true, processed: false }]);
    expect(await seatsOf(tenantId)).toBe(4);
  });
});

describe('the seat limit', () => {
  it('follows the subscription quantity, capped by the plan and overrides', async () => {
    const { tenantId, sub } = await paidSignup(3);
    expect(await seatsOf(tenantId)).toBe(3);
    await rig.mock.setQuantity(sub, 8);
    expect(await seatsOf(tenantId)).toBe(8);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, '{"seats": 5}')
         on conflict (tenant_id) do update set limits = excluded.limits`,
        [tenantId],
      ),
    );
    expect(await seatsOf(tenantId)).toBe(5);
    await rig.mock.setQuantity(sub, 2);
    expect(await seatsOf(tenantId)).toBe(2);
  });

  it('a seat change resets the cached tenant state of a running app at once', async () => {
    const { sub } = await paidSignup(2);
    const before = billingChanges();
    await rig.mock.setQuantity(sub, 4);
    expect(billingChanges()).toBeGreaterThan(before);
  });

  it('a renewal that fails and is then paid moves the clock through the stand-in', async () => {
    const { tenantId, sub } = await paidSignup();
    await rig.mock.renew(sub, 'failed');
    expect(await pastDueOf(tenantId)).not.toBeNull();
    expect((await subscriptionsOf(tenantId))[0]?.status).toBe('past_due');
    expect(await seatsOf(tenantId)).toBe(3);
    await rig.mock.renew(sub, 'paid');
    expect(await pastDueOf(tenantId)).toBeNull();
    expect((await subscriptionsOf(tenantId))[0]?.status).toBe('active');
  });
});
