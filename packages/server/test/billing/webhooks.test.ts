// Billing (step S064): Checkout against the Stripe stand-in, each webhook fixture, signatures,
// once-only processing and the seat limit from the subscription quantity.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { onBillingEvent } from '../../src/billing/events.ts';
import { billingChanges, createCheckout } from '../../src/billing/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  ensureStandardPlan,
  fixture,
  provisionForTest,
  recorded,
  signature,
  startSignup,
  subscriptionsOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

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

/**
 * An `invoice.payment_failed` or `invoice.paid` event about an invoice of `sub` that the stand-in
 * holds with `status` (and as attempted, unless `attempted` says otherwise): what Stripe answers
 * when the invoice is read again.
 */
function invoiceEventOf(
  type:
    | 'invoice.payment_failed'
    | 'invoice.paid'
    | 'invoice.voided'
    | 'invoice.marked_uncollectible',
  sub: string,
  status: 'open' | 'paid' | 'void' | 'uncollectible',
  attempted = true,
) {
  // The two events without a payment have the shape of a payment's (the stand-in has no fixture of them).
  const paid = type === 'invoice.payment_failed' ? type : 'invoice.paid';
  const event = { ...fixture(paid), type };
  event.id = `evt_${crypto.randomUUID()}`;
  const invoice = event.data.object;
  invoice.id = `in_${crypto.randomUUID().replaceAll('-', '')}`;
  invoice.parent.subscription_details.subscription = sub;
  invoice.customer = rig.mock.state.subscriptions.get(sub)?.customer;
  // The event shows the invoice as it was when the event was made; the stand-in holds it as it is now.
  rig.mock.state.invoices.set(invoice.id, { ...structuredClone(invoice), status, attempted });
  return event;
}

/** Sets what the stand-in holds as the subscription's status, as Stripe does before it sends an invoice event. */
function stripeStatus(sub: string, status: 'active' | 'past_due' | 'unpaid'): void {
  const held = rig.mock.state.subscriptions.get(sub);
  if (!held) throw new Error(`the stand-in has no subscription ${sub}`);
  held.status = status;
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
    // As at Stripe: the subscription is past due when the failed payment is announced.
    stripeStatus(sub, 'past_due');
    const res = await rig.post(event);
    expect(res.status).toBe(200);
    expect(await pastDueOf(tenantId)).toEqual(new Date(event.created * 1000));
    // `unpaid` (Stripe's name once it gave up collecting) is not paid either.
    const other = await paidSignup();
    const later = fixture('invoice.payment_failed');
    later.id = `evt_${crypto.randomUUID()}`;
    later.data.object.parent.subscription_details.subscription = other.sub;
    stripeStatus(other.sub, 'unpaid');
    expect((await rig.post(later)).status).toBe(200);
    expect(await pastDueOf(other.tenantId)).toEqual(new Date(later.created * 1000));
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
    const held = rig.mock.state.subscriptions.get(sub);
    event.data.object.customer = held?.customer;
    // As at Stripe: the subscription holds the 5 seats the event announces. What is saved is
    // read from Stripe, the event is only the occasion (review R14, M1).
    expect(event.data.object.items.data[0].quantity).toBe(5);
    if (held?.items.data[0]) held.items.data[0].quantity = 5;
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
    // As at Stripe: past due when the failure is announced, active again when it is paid.
    stripeStatus(sub, 'past_due');
    expect((await rig.post(failed)).status).toBe(200);
    expect(await pastDueOf(tenantId)).not.toBeNull();
    stripeStatus(sub, 'active');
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

// TS7E-F5: an event counts as processed only when its work is done. Before, the event id was
// recorded first, so a paid Checkout whose provisioning failed once was answered `processed:
// false` at Stripe's repeat: the workspace made later had no subscription row and no seat limit,
// and a failed `signup_mark_paid` left a paid customer without a workspace for good.
describe('an event whose work failed or is still running', () => {
  /** A Checkout paid at the stand-in whose webhooks were held back: its `completed` event. */
  async function heldCheckout(seats = 2) {
    const signup = await startSignup(seats);
    const checkout = await createCheckout(
      { signupId: signup.id, seats, ...urls, cancelUrl },
      { stripe: rig.stripe },
    );
    const id = checkout.url.split('/').at(-1) as string;
    const from = rig.held.length;
    await rig.hold(() =>
      fetch(`${rig.mock.url}/checkout/${id}/pay`, { method: 'POST', redirect: 'manual' }),
    );
    const event = rig.held
      .slice(from)
      .map((p) => JSON.parse(p))
      .find((e) => e.type === 'checkout.session.completed');
    if (!event) throw new Error('no checkout.session.completed was sent');
    return { signup, event };
  }
  const provisioning = () => ({
    stripe: rig.stripe,
    onPaid: async (signupId: string) => {
      await provisionForTest(signupId, rig.auth);
    },
  });
  const tenantsOf = (signupId: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query<{ tenant_id: string | null; status: string }>(
        'select tenant_id::text as tenant_id, status from platform.signups where id = $1::uuid',
        [signupId],
      ),
    );

  it("a paid Checkout whose provisioning failed is applied by Stripe's repeat", async () => {
    const { signup, event } = await heldCheckout(2);
    let fail = true;
    const deps = {
      stripe: rig.stripe,
      onPaid: async (signupId: string) => {
        if (fail) {
          fail = false;
          throw new Error('the database went away');
        }
        await provisionForTest(signupId, rig.auth);
      },
    };
    await expect(onBillingEvent(event, deps)).rejects.toThrow('the database went away');
    expect(await platformApi().signup_get(signup.id)).toMatchObject({
      status: 'paid',
      tenantId: null,
    });
    // What `signup.status` does after 15 s.
    const tenantId = await provisionForTest(signup.id, rig.auth);
    expect(await subscriptionsOf(tenantId)).toEqual([]);
    // Stripe's repeat of the same event does the work that is left.
    expect(await onBillingEvent(event, deps)).toBe(true);
    expect(await subscriptionsOf(tenantId)).toMatchObject([{ status: 'active', seats: 2 }]);
    expect(await seatsOf(tenantId)).toBe(2);
    // Done now: one more repeat changes nothing.
    expect(await onBillingEvent(event, deps)).toBe(false);
    expect(await subscriptionsOf(tenantId)).toHaveLength(1);
  });

  it('a signup_mark_paid that failed leaves no paid customer without a workspace', async () => {
    const { signup, event } = await heldCheckout(3);
    const real = platformApi();
    let fail = true;
    const platform = new Proxy(real, {
      get: (t, k) =>
        k === 'signup_mark_paid' && fail
          ? async () => {
              fail = false;
              throw Object.assign(new Error('connection lost'), { code: 'ECONNRESET' });
            }
          : Reflect.get(t, k),
    });
    const deps = { ...provisioning(), platform };
    await expect(onBillingEvent(event, deps)).rejects.toThrow('connection lost');
    expect((await real.signup_get(signup.id))?.status).toBe('started');
    expect(await onBillingEvent(event, deps)).toBe(true);
    const after = await real.signup_get(signup.id);
    expect(after).toMatchObject({ status: 'provisioned' });
    expect(await subscriptionsOf(after?.tenantId as string)).toMatchObject([
      { status: 'active', seats: 3 },
    ]);
  });

  it('a repeat beside a running first run is refused so that Stripe comes again, and runs once the first failed', async () => {
    const { signup, event } = await heldCheckout(2);
    let entered: () => void = () => {};
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let finish: (error?: Error) => void = () => {};
    const gate = new Promise<void>((resolve, reject) => {
      finish = (error) => (error ? reject(error) : resolve());
    });
    const first = onBillingEvent(event, {
      stripe: rig.stripe,
      onPaid: async () => {
        entered();
        await gate;
      },
    });
    first.catch(() => {});
    await inside;
    // The same event again while the first run is still at work: never "done", never 200.
    await expect(onBillingEvent(event, provisioning())).rejects.toMatchObject({ status: 409 });
    const res = await rig.post(event);
    // 409 exactly: not a 500 (which reads as a fault of ours) and never a 2xx.
    expect(res.status).toBe(409);
    expect(rig.paid).not.toContain(signup.id);
    // The first run fails: the next repeat does all of the work.
    finish(new Error('the first run died'));
    await expect(first).rejects.toThrow('the first run died');
    expect(await onBillingEvent(event, provisioning())).toBe(true);
    const after = await platformApi().signup_get(signup.id);
    expect(await subscriptionsOf(after?.tenantId as string)).toMatchObject([
      { status: 'active', seats: 2 },
    ]);
  });

  /** The claim of an event, as the database holds it. */
  const claimOf = async (eventId: string) =>
    (
      await withConn('migrator', 'platform', (c) =>
        c.query<{ token: string | null; held: boolean; tries: number }>(
          `select token::text as token, claimed_at is not null as held, tries
             from platform.billing_event_claims where event_id = $1`,
          [eventId],
        ),
      )
    )[0] ?? null;
  /** Makes the claim of an event `seconds` old. */
  const ageClaim = (eventId: string, seconds: number) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.billing_event_claims
            set claimed_at = clock_timestamp() - make_interval(secs => $2::int)
          where event_id = $1`,
        [eventId, seconds],
      ),
    );

  it('a run killed half-way is taken over once its lease of 300 seconds is over, not before', async () => {
    const { signup, event } = await heldCheckout(2);
    // A process that claimed the event and died: no answer, no release.
    const dead = newId();
    expect(await platformApi().billing_event_begin(event.id, dead)).toBe('run');
    await expect(onBillingEvent(event, provisioning())).rejects.toMatchObject({ status: 409 });
    // Not after four minutes either: a slow first run is not doubled.
    await ageClaim(event.id, 240);
    await expect(onBillingEvent(event, provisioning())).rejects.toMatchObject({ status: 409 });
    expect(await claimOf(event.id)).toMatchObject({ token: dead, tries: 1 });
    await ageClaim(event.id, 301);
    expect(await onBillingEvent(event, provisioning())).toBe(true);
    const after = await platformApi().signup_get(signup.id);
    expect(after?.status).toBe('provisioned');
    expect(await subscriptionsOf(after?.tenantId as string)).toHaveLength(1);
    expect(await onBillingEvent(event, provisioning())).toBe(false);
    // Done: recorded, and its claim is gone.
    expect(await recorded(event.id)).toBe(true);
    expect(await claimOf(event.id)).toBeNull();
  });

  // Review R14, S1: a run owns its claim.
  it('a run that was taken over can neither free nor finish the event under the run that holds it now', async () => {
    const api = platformApi();
    const id = `evt_${crypto.randomUUID()}`;
    const [slow, second] = [newId(), newId()];
    expect(await api.billing_event_begin(id, slow)).toBe('run');
    await ageClaim(id, 301);
    // The take-over renews the claim: it is the second run's, from now.
    expect(await api.billing_event_begin(id, second)).toBe('run');
    expect(await claimOf(id)).toMatchObject({ token: second, held: true, tries: 2 });
    expect(await api.billing_event_begin(id, newId())).toBe('busy');
    // The slow first run fails at last and releases: not its claim any more.
    expect(await api.billing_event_release(id, slow)).toBe(false);
    expect(await api.billing_event_begin(id, newId())).toBe('busy');
    // Or it ends at last and finishes: the second run can still fail, so the event is not done.
    expect(await api.billing_event_finish(id, slow)).toBe(false);
    expect(await recorded(id)).toBe(false);
    expect(await api.billing_event_begin(id, newId())).toBe('busy');
    // The run that holds it releases: free at once, and the row keeps its count.
    expect(await api.billing_event_release(id, second)).toBe(true);
    expect(await claimOf(id)).toMatchObject({ token: null, held: false, tries: 2 });
    const third = newId();
    expect(await api.billing_event_begin(id, third)).toBe('run');
    expect(await api.billing_event_finish(id, third)).toBe(true);
    expect(await recorded(id)).toBe(true);
    // A finished event stays finished: no release reopens it, no later run takes it.
    expect(await api.billing_event_release(id, third)).toBe(false);
    expect(await api.billing_event_begin(id, newId())).toBe('done');
    expect(await recorded(id)).toBe(true);
    expect(await claimOf(id)).toBeNull();
  });

  it('two deliveries at once, and the two event kinds of one session, make one workspace and one subscription row', async () => {
    const { signup, event } = await heldCheckout(4);
    const async_ = {
      ...event,
      id: `evt_${crypto.randomUUID()}`,
      type: 'checkout.session.async_payment_succeeded',
    };
    const runs = await Promise.allSettled([
      onBillingEvent(event, provisioning()),
      onBillingEvent(event, provisioning()),
      onBillingEvent(async_, provisioning()),
    ]);
    // Of the two deliveries of one id never both ran: one was told to come again.
    const same = runs.slice(0, 2);
    const ran = same.filter((r) => r.status === 'fulfilled' && r.value === true);
    expect(ran.length).toBeLessThanOrEqual(1);
    expect(same.filter((r) => r.status === 'rejected').length).toBeGreaterThanOrEqual(1);
    // The other event of the same session ran beside them. Where two runs make the same
    // organization at one moment the later one fails; its event is released, and Stripe repeats
    // whatever was not answered 200. After the repeats both events are done.
    for (const e of [event, async_]) {
      await onBillingEvent(e, provisioning()).catch(() => onBillingEvent(e, provisioning()));
      expect(await onBillingEvent(e, provisioning())).toBe(false);
    }
    const rows = await tenantsOf(signup.id);
    expect(rows).toHaveLength(1);
    const tenantId = rows[0]?.tenant_id as string;
    expect(rows[0]?.status).toBe('provisioned');
    expect(await subscriptionsOf(tenantId)).toMatchObject([{ status: 'active', seats: 4 }]);
    // No second workspace was begun beside it for the same company and owner.
    const made = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select t.id from platform.tenants t
          where t.name = (select s.company_name from platform.signups s where s.id = $1::uuid)`,
        [signup.id],
      ),
    );
    expect(made).toHaveLength(1);
    const orgs = await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from auth.organization where id = $1::uuid', [tenantId]),
    );
    expect(orgs).toHaveLength(1);
  });

  it('a paid Checkout of an unknown signup is done at once: Stripe does not send it for ever', async () => {
    const event = fixture('checkout.session.completed');
    event.id = `evt_${crypto.randomUUID()}`;
    Object.assign(event.data.object, {
      client_reference_id: crypto.randomUUID(),
      subscription: null,
    });
    const first = await rig.post(event);
    expect([first.status, await first.json()]).toEqual([200, { received: true, processed: true }]);
    const again = await rig.post(event);
    expect([again.status, await again.json()]).toEqual([200, { received: true, processed: false }]);
    expect(await platformApi().billing_event_begin(event.id, newId())).toBe('done');
  });

  it('a repeat of an old event that failed does not undo what a newer event did', async () => {
    const { tenantId, sub } = await paidSignup(2);
    const failedRun = async (id: string) => {
      const token = newId();
      expect(await platformApi().billing_event_begin(id, token)).toBe('run');
      expect(await platformApi().billing_event_release(id, token)).toBe(true);
    };
    // A change to 6 seats whose run failed; then a change to 4 that was applied.
    const earlier = buildEvent('customer.subscription.updated', {
      ...rig.mock.state.subscriptions.get(sub),
      items: {
        object: 'list',
        data: [{ ...rig.mock.state.subscriptions.get(sub)?.items.data[0], quantity: 6 }],
      },
    });
    // Its time does not show that it is the older one: the stand-in dates the change to 4 itself, and in
    // the next second that would drop this event before Stripe is asked (events-order.test.ts has that).
    earlier.created += 60;
    await failedRun(earlier.id);
    await rig.mock.setQuantity(sub, 4);
    expect(await seatsOf(tenantId)).toBe(4);
    const res = await rig.post(earlier);
    expect([res.status, await res.json()]).toEqual([200, { received: true, processed: true }]);
    // The subscription as Stripe holds it now, not as the old event shows it.
    expect(await seatsOf(tenantId)).toBe(4);
    // An old failed payment repeated after the invoice was paid starts no clock.
    const unpaid = invoiceEventOf('invoice.payment_failed', sub, 'paid');
    await failedRun(unpaid.id);
    expect((await rig.post(unpaid)).status).toBe(200);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  // Review R14, M1: every run that writes a subscription, a seat limit or the non-payment clock
  // judges by what Stripe holds now, the first run too. A delivery whose claim could not be
  // written (the database did not answer) comes back late as a first run.
  /** A `customer.subscription.updated` that shows the subscription with `quantity` seats. */
  function seatEvent(sub: string, quantity: number) {
    const now = rig.mock.state.subscriptions.get(sub);
    return buildEvent('customer.subscription.updated', {
      ...now,
      items: { object: 'list', data: [{ ...now?.items.data[0], quantity }] },
    });
  }
  /** `deps` whose named platform function, or read at Stripe, fails the first time it is called. */
  function failingOnce(what: 'billing_event_begin' | 'retrieve') {
    let fail = true;
    const once = <T extends object>(target: T, key: string): T =>
      new Proxy(target, {
        get: (t, k) =>
          k === key && fail
            ? async () => {
                fail = false;
                throw Object.assign(new Error('no answer'), { code: 'ECONNRESET' });
              }
            : Reflect.get(t, k),
      });
    const stripe =
      what === 'retrieve'
        ? new Proxy(rig.stripe, {
            get: (t, k) =>
              k === 'subscriptions' ? once(t.subscriptions, 'retrieve') : Reflect.get(t, k),
          })
        : rig.stripe;
    const platform =
      what === 'billing_event_begin' ? once(platformApi(), 'billing_event_begin') : platformApi();
    return { ...provisioning(), stripe, platform };
  }

  it('an old seat change whose claim could not be written does not undo a newer one when it comes back', async () => {
    const { tenantId, sub } = await paidSignup(2);
    // Its time does not show that it is the older one (Stripe counts whole seconds, and an event of an
    // earlier second is dropped before anything is read): only Stripe's present state can tell.
    const earlier = seatEvent(sub, 6);
    earlier.created += 60;
    const deps = failingOnce('billing_event_begin');
    await expect(onBillingEvent(earlier, deps)).rejects.toThrow('no answer');
    await rig.mock.setQuantity(sub, 4);
    expect(await seatsOf(tenantId)).toBe(4);
    // The old event again: its first run, and still Stripe's present state is what is saved.
    expect(await onBillingEvent(earlier, deps)).toBe(true);
    expect(await seatsOf(tenantId)).toBe(4);
  });

  it('a late first invoice.payment_failed starts no clock on a subscription that is active at Stripe', async () => {
    const { tenantId, sub } = await paidSignup(2);
    // The invoice was paid in between: Stripe holds it as paid, the old event shows it open.
    const late = invoiceEventOf('invoice.payment_failed', sub, 'paid');
    expect(late.data.object.status).toBe('open');
    expect(rig.mock.state.subscriptions.get(sub)?.status).toBe('active');
    const res = await rig.post(late);
    expect([res.status, await res.json()]).toEqual([200, { received: true, processed: true }]);
    expect(await pastDueOf(tenantId)).toBeNull();
    // And a late first invoice.paid clears no clock of a subscription that is unpaid at Stripe.
    await rig.mock.renew(sub, 'failed');
    const since = await pastDueOf(tenantId);
    expect(since).not.toBeNull();
    const paid = fixture('invoice.paid');
    paid.id = `evt_${crypto.randomUUID()}`;
    paid.data.object.parent.subscription_details.subscription = sub;
    expect((await rig.post(paid)).status).toBe(200);
    expect(await pastDueOf(tenantId)).toEqual(since);
  });

  // The coordinator's decision on review R14, M1: the run does not rest on Stripe already showing
  // the subscription as past due. It reads the invoice itself as well.
  it('a failed payment starts the clock while the subscription still reads active: the invoice is open and attempted', async () => {
    const { tenantId, sub } = await paidSignup(2);
    const failed = invoiceEventOf('invoice.payment_failed', sub, 'open');
    expect(rig.mock.state.subscriptions.get(sub)?.status).toBe('active');
    const res = await rig.post(failed);
    expect([res.status, await res.json()]).toEqual([200, { received: true, processed: true }]);
    expect(await pastDueOf(tenantId)).toEqual(new Date(failed.created * 1000));
  });

  it('an invoice that is paid, void, forgiven or not attempted starts no clock, nor one after the workspace came back on another subscription', async () => {
    const { tenantId, sub } = await paidSignup(2);
    for (const [status, attempted] of [
      ['paid', true],
      ['void', true],
      ['uncollectible', true],
      ['open', false],
    ] as const) {
      const event = invoiceEventOf('invoice.payment_failed', sub, status, attempted);
      // Only `user_forgiven` is a forgiving by hand; what Stripe wrote off is a debt (clock.test.ts).
      Object.assign(rig.mock.state.invoices.get(event.data.object.id) ?? {}, {
        status_details:
          status === 'uncollectible' ? { uncollectible: { reason: 'user_forgiven' } } : undefined,
      });
      expect((await rig.post(event)).status, status).toBe(200);
      expect(await pastDueOf(tenantId), status).toBeNull();
    }
    // A cancelled subscription whose invoice is still owed, read after the workspace came back.
    await rig.mock.cancel(sub);
    const back = await rig.stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [
        { price: rig.mock.state.subscriptions.get(sub)?.items.data[0]?.price.id, quantity: 2 },
      ],
      customer: rig.mock.state.subscriptions.get(sub)?.customer as string,
      success_url: urls.successUrl,
      metadata: { tenantId },
      subscription_data: { metadata: { tenantId } },
    });
    await rig.mock.pay(back.id);
    expect(await subscriptionsOf(tenantId)).toHaveLength(2);
    const after = invoiceEventOf('invoice.payment_failed', sub, 'open');
    expect((await rig.post(after)).status).toBe(200);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  it('of two failed invoices one is paid: the clock runs on until the other is paid too', async () => {
    const { tenantId, sub } = await paidSignup(2);
    const first = await rig.mock.renew(sub, 'failed');
    const since = await pastDueOf(tenantId);
    expect(since).not.toBeNull();
    const second = await rig.mock.renew(sub, 'failed');
    // The newer one is paid, and Stripe shows the subscription as active again (it follows the
    // newest invoice); the older one is still open.
    stripeStatus(sub, 'active');
    await rig.mock.payInvoice(second.id);
    expect(rig.mock.state.events.at(-1)).toMatchObject({ type: 'invoice.paid', status: 200 });
    expect(await pastDueOf(tenantId)).toEqual(since);
    await rig.mock.payInvoice(first.id);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  // Review R14 (second look), S1: a debt can go without a payment.
  it('an invoice voided or forgiven by hand clears the clock as a payment does; one Stripe wrote off by itself does not', async () => {
    for (const [type, status, reason, cleared] of [
      ['invoice.voided', 'void', null, true],
      ['invoice.marked_uncollectible', 'uncollectible', 'user_forgiven', true],
      ['invoice.marked_uncollectible', 'uncollectible', 'max_payment_attempts', false],
      ['invoice.marked_uncollectible', 'uncollectible', 'payment_not_received', false],
      // Not said who wrote it off: not taken for forgiven.
      ['invoice.marked_uncollectible', 'uncollectible', null, false],
    ] as const) {
      const { tenantId, sub } = await paidSignup(2);
      const failed = await rig.mock.renew(sub, 'failed');
      const since = await pastDueOf(tenantId);
      expect(since, `${type} ${reason}`).not.toBeNull();
      const event = invoiceEventOf(type, sub, status);
      // The event is about the invoice that failed, as Stripe holds it now.
      rig.mock.state.invoices.delete(event.data.object.id);
      event.data.object.id = failed.id;
      Object.assign(rig.mock.state.invoices.get(failed.id) ?? {}, {
        status,
        status_details: reason ? { uncollectible: { reason } } : undefined,
      });
      // Stripe calls the subscription active again in every case here (forgiving does that, and so
      // does a later invoice that was paid): only the invoice says whether the debt is gone.
      stripeStatus(sub, 'active');
      const res = await rig.post(event);
      expect([res.status, await res.json()], `${type} ${reason}`).toEqual([
        200,
        { received: true, processed: true },
      ]);
      expect(await pastDueOf(tenantId), `${type} ${reason}`).toEqual(cleared ? null : since);
    }
  });

  it('of two failed invoices one is voided: the clock runs on, and a voided one asks Stripe nothing while no clock runs', async () => {
    const { tenantId, sub } = await paidSignup(2);
    const never = new Proxy(rig.stripe, {
      get: (t, k) => {
        if (k === 'invoices' || k === 'subscriptions') throw new Error('Stripe was asked');
        return Reflect.get(t, k);
      },
    });
    const idle = invoiceEventOf('invoice.voided', sub, 'void');
    expect(await onBillingEvent(idle, { ...provisioning(), stripe: never })).toBe(true);
    await rig.mock.renew(sub, 'failed');
    const second = await rig.mock.renew(sub, 'failed');
    const since = await pastDueOf(tenantId);
    expect(since).not.toBeNull();
    const voided = invoiceEventOf('invoice.voided', sub, 'void');
    rig.mock.state.invoices.delete(voided.data.object.id);
    voided.data.object.id = second.id;
    Object.assign(rig.mock.state.invoices.get(second.id) ?? {}, { status: 'void' });
    expect((await rig.post(voided)).status).toBe(200);
    expect(await recorded(voided.id)).toBe(true);
    expect(await pastDueOf(tenantId)).toEqual(since);
  });

  // Review R14 (second look), S2: the customer can have more subscriptions at Stripe than the one
  // the workspace runs on (made by hand, or paid twice).
  it("an invoice of another subscription of the same customer neither starts nor clears the workspace's clock", async () => {
    const { tenantId, sub } = await paidSignup(2);
    const held = rig.mock.state.subscriptions.get(sub);
    // One that names nobody, and one that names the same signup: the platform has no row of either.
    const others = [{}, held?.metadata ?? {}].map((metadata) => {
      const id = `sub_${crypto.randomUUID().replaceAll('-', '')}`;
      const other = { ...structuredClone(held), id, metadata, status: 'active' };
      rig.mock.state.subscriptions.set(id, other as NonNullable<typeof held>);
      return { id, metadata };
    });
    const about = (type: 'invoice.payment_failed' | 'invoice.paid', other: (typeof others)[0]) => {
      const event = invoiceEventOf(type, other.id, type === 'invoice.paid' ? 'paid' : 'open');
      event.data.object.parent.subscription_details.metadata = other.metadata;
      return event;
    };
    const unpaid: string[] = [];
    for (const other of others) {
      const failed = about('invoice.payment_failed', other);
      unpaid.push(failed.data.object.id);
      const res = await rig.post(failed);
      expect([res.status, await res.json()]).toEqual([200, { received: true, processed: true }]);
      expect(await pastDueOf(tenantId)).toBeNull();
    }
    await rig.mock.renew(sub, 'failed');
    const since = await pastDueOf(tenantId);
    expect(since).not.toBeNull();
    for (const [i, other] of others.entries()) {
      // The other subscription's invoice is paid: nothing of that one is open any more.
      Object.assign(rig.mock.state.invoices.get(unpaid[i] as string) ?? {}, { status: 'paid' });
      const res = await rig.post(about('invoice.paid', other));
      expect([res.status, await res.json()]).toEqual([200, { received: true, processed: true }]);
      expect(await pastDueOf(tenantId)).toEqual(since);
    }
  });

  // Review R14 (second look), S3: the look at Stripe and the write of the clock are apart, and a
  // payment's run that finds no clock clears none.
  it('a failed payment judged before the payment and written after it leaves no clock on a paid subscription, in either order', async () => {
    /** The run of a failed payment that has judged and waits before it writes the clock. */
    const judgedNotWritten = async (sub: string, stripe = rig.stripe) => {
      const failed = invoiceEventOf('invoice.payment_failed', sub, 'open');
      stripeStatus(sub, 'past_due');
      let write: () => void = () => {};
      const mayWrite = new Promise<void>((resolve) => {
        write = resolve;
      });
      let judged: () => void = () => {};
      const atWrite = new Promise<void>((resolve) => {
        judged = resolve;
      });
      const real = platformApi();
      const platform = new Proxy(real, {
        get: (t, k) =>
          k === 'billing_clock_save'
            ? async (...args: Parameters<typeof t.billing_clock_save>) => {
                judged();
                await mayWrite;
                return t.billing_clock_save(...args);
              }
            : Reflect.get(t, k),
      });
      const run = onBillingEvent(failed, { ...provisioning(), stripe, platform });
      run.catch(() => {});
      await atWrite;
      return { failed, run, write };
    };
    /** The customer pays the failed invoice at Stripe, and the payment's event is applied. */
    const pays = async (sub: string, invoiceId: string, created?: number) => {
      Object.assign(rig.mock.state.invoices.get(invoiceId) ?? {}, { status: 'paid' });
      stripeStatus(sub, 'active');
      const paid = invoiceEventOf('invoice.paid', sub, 'paid');
      if (created) paid.created = created;
      expect(await onBillingEvent(paid, provisioning())).toBe(true);
    };

    // The payment, and its event, between the look and the write.
    const one = await paidSignup(2);
    const first = await judgedNotWritten(one.sub);
    await pays(one.sub, first.failed.data.object.id);
    expect(await pastDueOf(one.tenantId)).toBeNull();
    first.write();
    expect(await first.run).toBe(true);
    expect(await pastDueOf(one.tenantId)).toBeNull();

    // The same, and the payment's event is not newer than what is known (`created` has whole seconds):
    // it leaves no trace, so only the look after the write sees that it was paid.
    const same = await paidSignup(2);
    const before = invoiceEventOf('invoice.paid', same.sub, 'paid');
    expect(await onBillingEvent(before, provisioning())).toBe(true);
    const crossed = await judgedNotWritten(same.sub);
    await pays(same.sub, crossed.failed.data.object.id, before.created);
    crossed.write();
    expect(await crossed.run).toBe(true);
    expect(await pastDueOf(same.tenantId)).toBeNull();

    // The other order: the clock is written, then the payment comes and clears it.
    const two = await paidSignup(2);
    const second = await judgedNotWritten(two.sub);
    second.write();
    expect(await second.run).toBe(true);
    expect(await pastDueOf(two.tenantId)).toEqual(new Date(second.failed.created * 1000));
    await pays(two.sub, second.failed.data.object.id);
    expect(await pastDueOf(two.tenantId)).toBeNull();

    // The look after the write gets no answer: the event is released, and its repeat clears.
    const three = await paidSignup(2);
    let reads = 0;
    const subscriptions = new Proxy(rig.stripe.subscriptions, {
      get: (t, k) =>
        k === 'retrieve'
          ? async (id: string) => {
              reads += 1;
              if (reads === 2) throw Object.assign(new Error('no answer'), { code: 'ECONNRESET' });
              return t.retrieve(id);
            }
          : Reflect.get(t, k),
    });
    const deaf = new Proxy(rig.stripe, {
      get: (t, k) => (k === 'subscriptions' ? subscriptions : Reflect.get(t, k)),
    });
    const third = await judgedNotWritten(three.sub, deaf);
    await pays(three.sub, third.failed.data.object.id);
    third.write();
    await expect(third.run).rejects.toThrow('no answer');
    expect(await recorded(third.failed.id)).toBe(false);
    expect(await onBillingEvent(third.failed, provisioning())).toBe(true);
    expect(await pastDueOf(three.tenantId)).toBeNull();
  });

  it('a payment judged before a newer failure and written after it leaves the clock of the newer debt', async () => {
    /** The payment's run stops right before it clears the clock, once. */
    const judgedNotCleared = async (
      paid: Parameters<typeof onBillingEvent>[0],
      stripe = rig.stripe,
    ) => {
      let write: () => void = () => {};
      const mayWrite = new Promise<void>((resolve) => {
        write = resolve;
      });
      let judged: () => void = () => {};
      const atWrite = new Promise<void>((resolve) => {
        judged = resolve;
      });
      const platform = new Proxy(platformApi(), {
        get: (t, k) =>
          k === 'billing_clock_save'
            ? async (...args: Parameters<typeof t.billing_clock_save>) => {
                if (args[1] === null) {
                  judged();
                  await mayWrite;
                }
                return t.billing_clock_save(...args);
              }
            : Reflect.get(t, k),
      });
      const run = onBillingEvent(paid, { ...provisioning(), stripe, platform });
      run.catch(() => {});
      await atWrite;
      return { run, write };
    };
    /** A clock runs for an invoice that was paid just now; its event is not applied yet. */
    const paidDebt = async () => {
      const made = await paidSignup(2);
      const old = invoiceEventOf('invoice.payment_failed', made.sub, 'open');
      expect((await rig.post(old)).status).toBe(200);
      const since = await pastDueOf(made.tenantId);
      expect(since).not.toBeNull();
      Object.assign(rig.mock.state.invoices.get(old.data.object.id) ?? {}, { status: 'paid' });
      return { ...made, since, paid: invoiceEventOf('invoice.paid', made.sub, 'paid') };
    };

    const one = await paidDebt();
    const first = await judgedNotCleared(one.paid);
    // The next invoice fails, and its event is applied, between the look and the write.
    const next = invoiceEventOf('invoice.payment_failed', one.sub, 'open');
    expect(await onBillingEvent(next, provisioning())).toBe(true);
    first.write();
    expect(await first.run).toBe(true);
    expect(await pastDueOf(one.tenantId)).toEqual(one.since);
    // Paid as well: now the clock stops.
    Object.assign(rig.mock.state.invoices.get(next.data.object.id) ?? {}, { status: 'paid' });
    expect((await rig.post(invoiceEventOf('invoice.paid', one.sub, 'paid'))).status).toBe(200);
    expect(await pastDueOf(one.tenantId)).toBeNull();

    // The write is refused for the same reason, and the look that follows gets no answer: the clock was
    // never stopped, and the repeat judges anew.
    const two = await paidDebt();
    // One look asks for the open invoices once, and for the written-off ones beside them.
    let lists = 0;
    const invoices = new Proxy(rig.stripe.invoices, {
      get: (t, k) =>
        k === 'list'
          ? async (...args: Parameters<typeof t.list>) => {
              if (args[0]?.status === 'open') lists += 1;
              if (lists === 2) throw Object.assign(new Error('no answer'), { code: 'ECONNRESET' });
              return t.list(...args);
            }
          : Reflect.get(t, k),
    });
    const deaf = new Proxy(rig.stripe, {
      get: (t, k) => (k === 'invoices' ? invoices : Reflect.get(t, k)),
    });
    const second = await judgedNotCleared(two.paid, deaf);
    const between = invoiceEventOf('invoice.payment_failed', two.sub, 'open');
    expect(await onBillingEvent(between, provisioning())).toBe(true);
    Object.assign(rig.mock.state.invoices.get(between.data.object.id) ?? {}, { status: 'paid' });
    second.write();
    await expect(second.run).rejects.toThrow('no answer');
    expect(await recorded(two.paid.id)).toBe(false);
    expect(await pastDueOf(two.tenantId)).toEqual(two.since);
    expect(await onBillingEvent(two.paid, provisioning())).toBe(true);
    expect(await pastDueOf(two.tenantId)).toBeNull();
  });

  it('a read of the invoice, or of the open invoices, that fails releases the event', async () => {
    const { tenantId, sub } = await paidSignup(2);
    const failingInvoices = (method: 'retrieve' | 'list') => {
      let fail = true;
      const invoices = new Proxy(rig.stripe.invoices, {
        get: (t, k) =>
          k === method && fail
            ? async () => {
                fail = false;
                throw Object.assign(new Error('no answer'), { code: 'ECONNRESET' });
              }
            : Reflect.get(t, k),
      });
      const stripe = new Proxy(rig.stripe, {
        get: (t, k) => (k === 'invoices' ? invoices : Reflect.get(t, k)),
      });
      return { ...provisioning(), stripe };
    };
    const failed = invoiceEventOf('invoice.payment_failed', sub, 'open');
    const lost = failingInvoices('retrieve');
    await expect(onBillingEvent(failed, lost)).rejects.toThrow('no answer');
    expect(await pastDueOf(tenantId)).toBeNull();
    expect(await recorded(failed.id)).toBe(false);
    expect(await onBillingEvent(failed, lost)).toBe(true);
    const since = await pastDueOf(tenantId);
    expect(since).toEqual(new Date(failed.created * 1000));
    // The payment: the list of what is still open cannot be read, so nothing is cleared yet.
    const invoice = rig.mock.state.invoices.get(failed.data.object.id);
    if (invoice) invoice.status = 'paid';
    const paid = invoiceEventOf('invoice.paid', sub, 'paid');
    const unread = failingInvoices('list');
    await expect(onBillingEvent(paid, unread)).rejects.toThrow('no answer');
    expect(await pastDueOf(tenantId)).toEqual(since);
    expect(await onBillingEvent(paid, unread)).toBe(true);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  it('a payment asks Stripe nothing while no clock runs, and an invoice that is owed holds the clock from whichever page of the list it is on', async () => {
    const { tenantId, sub } = await paidSignup(2);
    let lists = 0;
    /** The open invoices of the subscription as pages of one; `true`: its payment was tried. */
    const answering = (pages: boolean[]) => {
      const invoices = new Proxy(rig.stripe.invoices, {
        get: (t, k) =>
          k === 'list'
            ? async (asked: { status?: string; starting_after?: string }) => {
                lists++;
                if (asked.status !== 'open') return { object: 'list', data: [], has_more: false };
                // None shown and more said to be there: no answer.
                if (pages.length === 0) return { object: 'list', data: [], has_more: true };
                const at = asked.starting_after ? Number(asked.starting_after.slice(3)) + 1 : 0;
                const one = {
                  id: `in_${at}`,
                  status: 'open',
                  attempted: pages[at],
                  due_date: null,
                };
                return { object: 'list', data: [one], has_more: at < pages.length - 1 };
              }
            : Reflect.get(t, k),
      });
      const stripe = new Proxy(rig.stripe, {
        get: (t, k) => (k === 'invoices' ? invoices : Reflect.get(t, k)),
      });
      return { ...provisioning(), stripe };
    };
    expect(
      await onBillingEvent(invoiceEventOf('invoice.paid', sub, 'paid'), answering([true])),
    ).toBe(true);
    expect(lists).toBe(0);
    await platformApi('migrator').billing_set_past_due(tenantId, new Date(Date.now() - 86_400_000));
    const since = await pastDueOf(tenantId);
    // The one that is owed is on the second page: every page is read, and the clock runs on.
    expect(
      await onBillingEvent(invoiceEventOf('invoice.paid', sub, 'paid'), answering([false, true])),
    ).toBe(true);
    expect(lists).toBe(3);
    expect(await pastDueOf(tenantId)).toEqual(since);
    const cut = invoiceEventOf('invoice.paid', sub, 'paid');
    await expect(onBillingEvent(cut, answering([]))).rejects.toThrow('stopped before its end');
    expect(await pastDueOf(tenantId)).toEqual(since);
    // Stripe sends the same event again, and now the whole list is read.
    expect(await onBillingEvent(cut, answering([false, false]))).toBe(true);
    expect(await pastDueOf(tenantId)).toBeNull();
  });

  it('an invoice that names no subscription changes no clock, owed or paid', async () => {
    const { tenantId, sub } = await paidSignup(2);
    const customer = rig.mock.state.subscriptions.get(sub)?.customer;
    /** A one-off invoice of the tenant's customer, made by hand at Stripe, held there with `status`. */
    const oneOff = (type: 'invoice.payment_failed' | 'invoice.paid', status: 'open' | 'paid') => {
      const id = `in_${crypto.randomUUID().replaceAll('-', '')}`;
      const invoice = { ...fixture(type).data.object, id, customer, parent: null };
      rig.mock.state.invoices.set(id, { ...structuredClone(invoice), status, attempted: true });
      return buildEvent(type, invoice);
    };
    // Its failure comes late, after it was paid: no clock.
    expect((await rig.post(oneOff('invoice.payment_failed', 'paid'))).status).toBe(200);
    expect(await pastDueOf(tenantId)).toBeNull();
    // It is still open after a try: the customer owes it, but it is not for the workspace.
    const failed = oneOff('invoice.payment_failed', 'open');
    expect((await rig.post(failed)).status).toBe(200);
    expect(await pastDueOf(tenantId)).toBeNull();
    // And one that was paid clears no clock of the subscription.
    await rig.mock.renew(sub, 'failed');
    const since = await pastDueOf(tenantId);
    expect(since).not.toBeNull();
    expect((await rig.post(oneOff('invoice.paid', 'paid'))).status).toBe(200);
    expect(await pastDueOf(tenantId)).toEqual(since);
  });

  it('a read at Stripe that fails: the event is released and repeated, never taken as done', async () => {
    const { tenantId, sub } = await paidSignup(2);
    // A seat change, in its first run.
    const change = seatEvent(sub, 5);
    // Not older than the event `setQuantity` sends below, whenever a second begins between the two.
    change.created += 60;
    const deps = failingOnce('retrieve');
    await expect(onBillingEvent(change, deps)).rejects.toThrow('no answer');
    expect(await seatsOf(tenantId)).toBe(2);
    // Stripe's own event of that change is held back: a second later than ours, it would make ours the
    // older one, which is dropped (Stripe counts whole seconds).
    await rig.hold(() => rig.mock.setQuantity(sub, 5));
    expect(await onBillingEvent(change, deps)).toBe(true);
    expect(await seatsOf(tenantId)).toBe(5);
    expect(await onBillingEvent(change, deps)).toBe(false);
    // A failed payment, through the route: 500, and no clock from the event's own word.
    const unpaid = fixture('invoice.payment_failed');
    unpaid.id = `evt_${crypto.randomUUID()}`;
    unpaid.data.object.parent.subscription_details.subscription = sub;
    stripeStatus(sub, 'past_due');
    const lost = failingOnce('retrieve');
    await expect(onBillingEvent(unpaid, lost)).rejects.toThrow('no answer');
    expect(await pastDueOf(tenantId)).toBeNull();
    expect(await onBillingEvent(unpaid, lost)).toBe(true);
    expect(await pastDueOf(tenantId)).toEqual(new Date(unpaid.created * 1000));
  });

  // Review R14, S2.
  it('a paid Checkout whose reference is no id of ours is an unknown signup: done, not a failure', async () => {
    const event = fixture('checkout.session.completed');
    event.id = `evt_${crypto.randomUUID()}`;
    Object.assign(event.data.object, { client_reference_id: 'no-signup-of-ours' });
    const first = await rig.post(event);
    expect([first.status, await first.json()]).toEqual([200, { received: true, processed: true }]);
    expect(await recorded(event.id)).toBe(true);
    expect(await claimOf(event.id)).toBeNull();
  });

  it('an event whose work fails every time stays open, with its first time and its count', async () => {
    const { event } = await heldCheckout(2);
    // Its subscription cannot be read at Stripe: the work fails at every delivery.
    const broken = {
      ...event,
      data: { object: { ...event.data.object, subscription: 'sub_nobody_has' } },
    };
    for (let n = 0; n < 3; n++) expect((await rig.post(broken)).status).toBe(500);
    expect(await recorded(event.id)).toBe(false);
    expect(await claimOf(event.id)).toMatchObject({ token: null, held: false, tries: 3 });
    // That row is what docs/RUNBOOK.md lists and the alert `billing_event_open` counts once it is
    // an hour old (packages/server-admin/test/fleet/billing-events.test.ts). Done: it is gone.
    expect((await rig.post(event)).status).toBe(200);
    expect(await recorded(event.id)).toBe(true);
    expect(await claimOf(event.id)).toBeNull();
  });

  // Review R14, S3: what a build that still calls `billing_event_once` does beside this one.
  it('billing_event_once of the old build: its event is done for this build, and it does not see a claim', async () => {
    const api = platformApi();
    const id = `evt_${crypto.randomUUID()}`;
    expect(await api.billing_event_once(id)).toBe(true);
    expect(await api.billing_event_once(id)).toBe(false);
    // This build reads it as done: it does not run the event a second time.
    expect(await api.billing_event_begin(id, newId())).toBe('done');
    // An event this build holds, or released after a failure, is new to the old build: it
    // takes it and works (recording first, as it always did), it does not answer "seen".
    const held = `evt_${crypto.randomUUID()}`;
    const run = newId();
    expect(await api.billing_event_begin(held, run)).toBe('run');
    expect(await api.billing_event_once(held)).toBe(true);
    // From then on the event is the old build's: done for every later run of this build, and
    // the claim that was left goes with the next look.
    expect(await api.billing_event_finish(held, run)).toBe(true);
    expect(await api.billing_event_begin(held, newId())).toBe('done');
    const released = `evt_${crypto.randomUUID()}`;
    const failed = newId();
    expect(await api.billing_event_begin(released, failed)).toBe('run');
    expect(await api.billing_event_release(released, failed)).toBe(true);
    expect(await api.billing_event_once(released)).toBe(true);
    expect(await claimOf(released)).not.toBeNull();
    expect(await api.billing_event_begin(released, newId())).toBe('done');
    expect(await claimOf(released)).toBeNull();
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
    const failed = await rig.mock.renew(sub, 'failed');
    expect(await pastDueOf(tenantId)).not.toBeNull();
    expect((await subscriptionsOf(tenantId))[0]?.status).toBe('past_due');
    expect(await seatsOf(tenantId)).toBe(3);
    // Stripe's retry of the failed invoice succeeds (a later paid renewal would leave it open).
    await rig.mock.payInvoice(failed.id);
    expect(await pastDueOf(tenantId)).toBeNull();
    expect((await subscriptionsOf(tenantId))[0]?.status).toBe('active');
  });
});
