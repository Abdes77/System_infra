// The non-payment clock (review R14c): the only thing that ever shuts a workspace that does not
// pay. It is cleared only by proof that nothing is owed, and whoever has paid everything never
// keeps one. Every case runs through the stand-in's own invoices, whose states follow Stripe's.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { onBillingEvent } from '../../src/billing/events.ts';
import { createCheckout, createTenantCheckout } from '../../src/billing/index.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  cardlessOffer,
  ensureStandardPlan,
  fixture,
  recorded,
  startSignup,
  subscriptionsOf,
  testPlan,
  trialTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
let planKey: string;
const urls = {
  successUrl: 'https://app.erp.test/done?session={CHECKOUT_SESSION_ID}',
  cancelUrl: 'https://app.erp.test/cancelled',
};
type Held = NonNullable<ReturnType<typeof rig.mock.state.subscriptions.get>>;

beforeAll(async () => {
  await ensureStandardPlan();
  rig = await billingRig();
  planKey = await testPlan(rig, 'clock', { unitAmount: 1000 });
});
afterAll(async () => {
  await rig?.close();
});

const sessionIdOf = (url: string) => url.split('/').at(-1) as string;

/** A workspace that signed up and paid, with its subscription. */
async function paidSignup(seats = 2) {
  const signup = await startSignup(seats);
  const checkout = await createCheckout(
    { signupId: signup.id, seats, ...urls },
    { stripe: rig.stripe },
  );
  const session = await rig.mock.pay(checkout.id);
  const tenantId = (await platformApi().signup_get(signup.id))?.tenantId as string;
  return { signup, tenantId, sub: session.subscription as string };
}

/** The same, one renewal unpaid: the clock runs since `since`. */
async function overdue() {
  const made = await paidSignup();
  const failed = await rig.mock.renew(made.sub, 'failed');
  const since = await clockOf(made.tenantId);
  expect(since).not.toBeNull();
  return { ...made, invoice: failed.id as string, since };
}

const clockOf = async (tenantId: string) =>
  (await platformApi().tenant_runtime(tenantId))?.pastDueSince ?? null;
const stateOf = async (tenantId: string) => (await platformApi().billing_state(tenantId)).state;
const held = (sub: string): Held => {
  const found = rig.mock.state.subscriptions.get(sub);
  if (!found) throw new Error(`the stand-in has no subscription ${sub}`);
  return found;
};
/** An `invoice.*` event about an invoice the stand-in holds, as it is there now. */
const about = (type: string, invoiceId: string) =>
  buildEvent(type, rig.mock.state.invoices.get(invoiceId));

/** Posts an event: it must be done, whatever it changes. */
async function done(event: { id: string }) {
  const res = await rig.post(event);
  expect([res.status, await res.json()]).toEqual([200, { received: true, processed: true }]);
}

/** `billing.checkout` of a workspace that has no current subscription: the session's id. */
async function comeBack(tenantId: string): Promise<string> {
  const { url } = await createTenantCheckout(
    { tenantId, planKey, seats: 2, ...urls, seatsInUse: async () => 1, email: 'a@b.c' },
    { stripe: rig.stripe },
  );
  return sessionIdOf(url);
}

/** A subscription made by hand at Stripe for the customer of `sub`: the platform has no row of it. */
function byHand(sub: string, status: string, metadata: Record<string, string> = {}): string {
  const id = `sub_${crypto.randomUUID().replaceAll('-', '')}`;
  rig.mock.state.subscriptions.set(id, { ...structuredClone(held(sub)), id, metadata, status });
  return id;
}

describe('the clock of a customer who does not pay', () => {
  it('Stripe gives up, cancels and writes the invoice off: no event of it clears the clock, in any order', async () => {
    for (const reason of ['max_payment_attempts', 'payment_not_received'] as const) {
      const { tenantId, sub, invoice, since } = await overdue();
      await rig.mock.cancel(sub);
      expect(await clockOf(tenantId), 'the end of the subscription').toEqual(since);
      await rig.mock.writeOff(invoice, reason);
      expect(await clockOf(tenantId), 'the write-off').toEqual(since);
      // The last failed try, and a late delivery of an older one, after both.
      await done(about('invoice.payment_failed', invoice));
      expect(await clockOf(tenantId), 'the last failure').toEqual(since);
      await done(about('invoice.marked_uncollectible', invoice));
      expect(await clockOf(tenantId), 'the write-off again').toEqual(since);
      // The customer pays it after all: nothing is owed any more.
      await rig.mock.payInvoice(invoice);
      expect(await clockOf(tenantId), 'paid').toBeNull();
    }
  });

  it('only `user_forgiven` is a forgiving by hand: every reason of Stripe itself, an unknown one and none are not', async () => {
    const { tenantId, invoice, since } = await overdue();
    const at = rig.mock.state.invoices.get(invoice);
    for (const reason of [
      'subscription_canceled',
      'subscription_paused',
      'max_payment_attempts',
      'payment_not_received',
      'a_reason_of_next_year',
      null,
    ]) {
      Object.assign(at ?? {}, {
        status: 'uncollectible',
        status_details: reason ? { uncollectible: { reason } } : undefined,
      });
      await done(about('invoice.marked_uncollectible', invoice));
      expect(await clockOf(tenantId), String(reason)).toEqual(since);
      await done(about('invoice.payment_failed', invoice));
      expect(await clockOf(tenantId), `${reason}, the failure again`).toEqual(since);
    }
    Object.assign(at ?? {}, { status: 'open', status_details: undefined });
    await rig.mock.writeOff(invoice, 'user_forgiven');
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('an invoice Stripe wrote off stays owed when another one is paid, until it is paid or voided by hand', async () => {
    const { tenantId, sub, invoice, since } = await overdue();
    await rig.mock.writeOff(invoice, 'max_payment_attempts');
    // The next renewal is paid, and Stripe shows the subscription as active again.
    await rig.mock.renew(sub, 'paid');
    expect(held(sub).status).toBe('active');
    expect(await clockOf(tenantId)).toEqual(since);
    await rig.mock.voidInvoice(invoice);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('a Checkout that was begun and never paid clears nothing: declined, expired, voided, and each event again', async () => {
    const { tenantId, sub, invoice, since } = await overdue();
    await rig.mock.cancel(sub);
    const declined = await rig.mock.decline(await comeBack(tenantId));
    const second = declined.subscription.id;
    expect(await clockOf(tenantId), 'declined').toEqual(since);
    await done(buildEvent('customer.subscription.updated', held(second)));
    await done(about('invoice.voided', declined.invoice.id));
    expect(await clockOf(tenantId), 'still incomplete').toEqual(since);
    await rig.mock.expireIncomplete(second);
    expect(await clockOf(tenantId), 'expired').toEqual(since);
    for (const type of ['invoice.payment_failed', 'invoice.voided', 'invoice.paid']) {
      await done(about(type, declined.invoice.id));
      expect(await clockOf(tenantId), type).toEqual(since);
    }
    await rig.mock.payInvoice(invoice);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('a voided or written-off invoice of another running subscription clears nothing either', async () => {
    const { tenantId, sub, since } = await overdue();
    await rig.mock.cancel(sub);
    const other = byHand(sub, 'active', { tenantId });
    for (const settle of [rig.mock.voidInvoice, rig.mock.writeOff]) {
      const invoice = await rig.hold(() => rig.mock.renew(other, 'failed'));
      await rig.hold(() => settle(invoice.id));
      held(other).status = 'active';
      await done(about('invoice.voided', invoice.id));
      await done(about('invoice.marked_uncollectible', invoice.id));
      await done(about('invoice.payment_failed', invoice.id));
      // Nothing of it was ever paid: the word of a payment alone is no proof.
      await done(about('invoice.paid', invoice.id));
      expect(await clockOf(tenantId)).toEqual(since);
    }
  });

  it("another subscription's paid invoice clears nothing while the workspace's own is unpaid, nor one that names nobody", async () => {
    const { tenantId, sub, invoice, since } = await overdue();
    held(sub).status = 'unpaid';
    await done(buildEvent('customer.subscription.updated', held(sub)));
    expect(await subscriptionsOf(tenantId)).toMatchObject([{ status: 'unpaid' }]);
    const paidOf = async (id: string) => {
      const made = await rig.hold(() => rig.mock.renew(id, 'paid'));
      await done(about('invoice.paid', made.id));
    };
    // The customer comes back through billing.checkout while the old one is still `unpaid`.
    await rig.mock.pay(await comeBack(tenantId));
    expect(await subscriptionsOf(tenantId)).toHaveLength(2);
    expect(await clockOf(tenantId), 'the new one is paid, the old one unpaid').toEqual(since);
    await rig.mock.payInvoice(invoice);
    expect(await clockOf(tenantId)).toBeNull();

    // The same with a new one made by hand that names the workspace.
    const hand = await overdue();
    held(hand.sub).status = 'unpaid';
    await done(buildEvent('customer.subscription.updated', held(hand.sub)));
    await paidOf(byHand(hand.sub, 'active', { tenantId: hand.tenantId }));
    expect(await clockOf(hand.tenantId), 'the own one is unpaid').toEqual(hand.since);
    await rig.mock.cancel(hand.sub);
    expect(await clockOf(hand.tenantId), 'the old one cancelled, the new one paid').toBeNull();

    // Without a running one of its own: a subscription for something else at Stripe.
    const ended = await overdue();
    await rig.mock.cancel(ended.sub);
    const stray = byHand(ended.sub, 'active');
    await paidOf(stray);
    expect(await clockOf(ended.tenantId), 'it names nobody').toEqual(ended.since);
    await done(buildEvent('customer.subscription.updated', held(stray)));
    expect(await clockOf(ended.tenantId), 'nor by its own events').toEqual(ended.since);
    expect(await subscriptionsOf(ended.tenantId)).toMatchObject([{ status: 'canceled' }]);
    // Staff name the workspace in its metadata (docs/RUNBOOK.md): that is an update, and it counts.
    held(stray).metadata = { tenantId: ended.tenantId };
    await done(buildEvent('customer.subscription.updated', held(stray)));
    expect(await clockOf(ended.tenantId)).toBeNull();
    expect(await subscriptionsOf(ended.tenantId)).toHaveLength(2);
  });

  it('an old subscription, settled, clears nothing of the one the workspace runs on now', async () => {
    const { tenantId, sub, invoice } = await overdue();
    await rig.mock.cancel(sub);
    const session = await rig.mock.pay(await comeBack(tenantId));
    expect(await clockOf(tenantId)).toBeNull();
    const debt = await rig.mock.renew(session.subscription as string, 'failed');
    const since = await clockOf(tenantId);
    expect(since).not.toBeNull();
    await rig.mock.payInvoice(invoice);
    expect(await clockOf(tenantId)).toEqual(since);
    await rig.mock.payInvoice(debt.id);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('a new subscription that nobody paid yet clears nothing by saying `active`', async () => {
    const { tenantId, sub, since } = await overdue();
    await rig.mock.cancel(sub);
    // Made by hand, to be paid by invoice: `active` at once, its first invoice open.
    const other = byHand(sub, 'active', { tenantId });
    const first = await rig.hold(() => rig.mock.renew(other, 'failed'));
    Object.assign(rig.mock.state.invoices.get(first.id) ?? {}, { attempted: false });
    held(other).status = 'active';
    await done(buildEvent('customer.subscription.updated', held(other)));
    expect(await clockOf(tenantId)).toEqual(since);
    await rig.mock.payInvoice(first.id);
    expect(await clockOf(tenantId)).toBeNull();
  });
});

describe('the clock of a customer who pays', () => {
  it('a cancelled customer who comes back and pays loses the clock, before the new subscription is attached', async () => {
    const { tenantId, sub } = await overdue();
    await rig.mock.cancel(sub);
    const id = await comeBack(tenantId);
    const session = await rig.hold(() => rig.mock.pay(id));
    await done(about('invoice.paid', session.invoice as string));
    expect(await clockOf(tenantId)).toBeNull();
    // The payment gave it its row, the attach finds it there.
    expect(await subscriptionsOf(tenantId)).toHaveLength(2);
    const attach = rig.held.map((p) => JSON.parse(p) as { id: string; type: string });
    await done(attach.findLast((e) => e.type === 'checkout.session.completed') as { id: string });
    expect(await subscriptionsOf(tenantId)).toHaveLength(2);
  });

  it('a payment that comes before the attach counts only for a subscription that runs, and was paid more than nothing', async () => {
    const { signup, tenantId, sub, since } = await overdue();
    await rig.mock.cancel(sub);
    const next = byHand(sub, 'active', { signupId: signup.id });
    const invoice = await rig.hold(() => rig.mock.renew(next, 'paid'));
    for (const status of ['incomplete', 'incomplete_expired', 'canceled']) {
      held(next).status = status;
      await done(about('invoice.paid', invoice.id));
      await done(buildEvent('customer.subscription.updated', held(next)));
      expect(await clockOf(tenantId), status).toEqual(since);
      expect(await subscriptionsOf(tenantId), status).toHaveLength(1);
    }
    // A trial begins with a paid invoice of nothing.
    const first = rig.mock.state.invoices.get(invoice.id);
    const { total } = first ?? {};
    Object.assign(first ?? {}, { total: 0 });
    held(next).status = 'trialing';
    await done(about('invoice.paid', invoice.id));
    expect(await clockOf(tenantId), 'a trial').toEqual(since);
    Object.assign(first ?? {}, { total });
    held(next).status = 'active';
    await done(about('invoice.paid', invoice.id));
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('the old debt is paid while a declined Checkout still waits: nothing is owed', async () => {
    const { tenantId, sub, invoice, since } = await overdue();
    await rig.mock.cancel(sub);
    const declined = await rig.mock.decline(await comeBack(tenantId));
    await done(buildEvent('customer.subscription.updated', held(declined.subscription.id)));
    expect(await clockOf(tenantId)).toEqual(since);
    await rig.mock.payInvoice(invoice);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('a lost invoice.paid is healed by the next subscription event, one that reads the end too', async () => {
    const { tenantId, sub, invoice, since } = await overdue();
    // The event says active while the invoice is still open: Stripe follows the newest invoice.
    held(sub).status = 'active';
    await done(buildEvent('customer.subscription.updated', held(sub)));
    expect(await clockOf(tenantId), 'the invoice is still owed').toEqual(since);
    held(sub).status = 'past_due';
    await rig.hold(() => rig.mock.payInvoice(invoice));
    // An old copy that says active: what Stripe holds now decides.
    await done(buildEvent('customer.subscription.updated', held(sub)));
    expect(await clockOf(tenantId)).toBeNull();

    const other = await overdue();
    const cancelled = await rig.hold(async () => {
      await rig.mock.payInvoice(other.invoice);
      return rig.mock.cancel(other.sub);
    });
    expect(await clockOf(other.tenantId)).toEqual(other.since);
    // The end itself, and where that was lost too: a note staff leave in its metadata.
    await done(buildEvent('customer.subscription.deleted', cancelled));
    expect(await clockOf(other.tenantId), 'the end').toBeNull();
    await platformApi().billing_set_past_due(other.tenantId, other.since);
    await done(buildEvent('customer.subscription.updated', held(other.sub)));
    expect(await clockOf(other.tenantId), 'a note on the ended one').toBeNull();
  });

  it('the next invoice, made but not tried yet, holds no clock', async () => {
    const { tenantId, sub, invoice } = await overdue();
    const next = await rig.hold(() => rig.mock.renew(sub, 'failed'));
    Object.assign(rig.mock.state.invoices.get(next.id) ?? {}, { attempted: false });
    await rig.mock.payInvoice(invoice);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('a subscription event asks Stripe for no invoice while no clock runs', async () => {
    const { sub } = await paidSignup();
    const stripe = new Proxy(rig.stripe, {
      get: (t, k) => {
        if (k === 'invoices') throw new Error('Stripe was asked for invoices');
        return Reflect.get(t, k);
      },
    });
    const event = buildEvent('customer.subscription.updated', held(sub));
    expect(await onBillingEvent(event, { stripe })).toBe(true);
  });

  // docs.stripe.com, read on 25 December 2026: a debit is `processing` for days, "the payment
  // can't be guaranteed" meanwhile, and the subscription may already read `active`.
  it('a debit in process starts no clock and clears none: only its success is a payment', async () => {
    const { tenantId, sub, invoice, since } = await overdue();
    // The next invoice is with the bank: open and tried, no failure was sent.
    const inProcess = await rig.hold(() => rig.mock.renew(sub, 'failed'));
    held(sub).status = 'active';
    await rig.mock.payInvoice(invoice);
    expect(await clockOf(tenantId)).toEqual(since);
    await rig.mock.payInvoice(inProcess.id);
    expect(await clockOf(tenantId)).toBeNull();

    const paidUp = await paidSignup();
    await rig.hold(() => rig.mock.renew(paidUp.sub, 'failed'));
    held(paidUp.sub).status = 'active';
    await done(buildEvent('customer.subscription.updated', held(paidUp.sub)));
    expect(await clockOf(paidUp.tenantId)).toBeNull();
  });

  it('a declined first Checkout of a trial workspace starts no clock, and the trial runs on', async () => {
    const { tenantId } = await trialTenant(rig, await cardlessOffer(), 10);
    const customer = await rig.stripe.customers.create({ email: 'trial@example.test' });
    await withConn('migrator', 'platform', (c) =>
      c.query('update auth.organization set stripe_customer_id = $2 where id = $1::uuid', [
        tenantId,
        customer.id,
      ]),
    );
    const declined = await rig.mock.decline(await comeBack(tenantId));
    expect(rig.mock.state.events.at(-1)).toMatchObject({
      type: 'invoice.payment_failed',
      status: 200,
    });
    expect(await clockOf(tenantId)).toBeNull();
    await rig.mock.expireIncomplete(declined.subscription.id);
    await done(about('invoice.payment_failed', declined.invoice.id));
    expect(await clockOf(tenantId)).toBeNull();
    expect(await stateOf(tenantId)).toBe('trialing');
  });
});

describe('a workspace whose subscriptions are not all as usual', () => {
  /** It runs on a subscription by debit: `active` at once, before any payment came through. */
  async function debit() {
    const { signup, tenantId, sub } = await paidSignup();
    await rig.mock.cancel(sub);
    const next = byHand(sub, 'active', { tenantId });
    await done(buildEvent('customer.subscription.updated', held(next)));
    expect(await subscriptionsOf(tenantId)).toHaveLength(2);
    return { signup, tenantId, sub, next };
  }
  const invoiceOf = (sub: string) =>
    [...rig.mock.state.invoices.values()].find(
      (i) => i.parent?.subscription_details?.subscription === sub,
    )?.id as string;

  it('one that ran and was never paid is still its own after the end: owed, and given up, as any other', async () => {
    const { tenantId, sub, next } = await debit();
    const invoice = await rig.mock.renew(next, 'failed');
    const since = await clockOf(tenantId);
    expect(since).not.toBeNull();
    await rig.mock.cancel(next);
    await done(about('invoice.paid', invoiceOf(sub)));
    expect(await clockOf(tenantId), 'an event of the older, paid one').toEqual(since);
    await rig.mock.voidInvoice(invoice.id);
    expect(await clockOf(tenantId), 'given up').toBeNull();

    const late = await debit();
    const failed = await rig.hold(() => rig.mock.renew(late.next, 'failed'));
    await rig.mock.cancel(late.next);
    await done(about('invoice.payment_failed', failed.id));
    expect(await clockOf(late.tenantId), 'the failure read after the end').not.toBeNull();
    await rig.mock.writeOff(failed.id, 'user_forgiven');
    expect(await clockOf(late.tenantId), 'forgiven').toBeNull();
  });

  it('nothing owed before the end, and the only invoice after it given up: no clock', async () => {
    const { tenantId, next } = await debit();
    const invoice = await rig.mock.renew(next, 'failed');
    await rig.mock.voidInvoice(invoice.id);
    held(next).status = 'active';
    await done(buildEvent('customer.subscription.updated', held(next)));
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('a subscription that names nobody starts no clock, nor does one that names no workspace of ours', async () => {
    const { tenantId, sub } = await paidSignup();
    await rig.mock.cancel(sub);
    for (const metadata of [{}, { tenantId: 'none-of-ours' }] as Record<string, string>[]) {
      const stray = byHand(sub, 'active', metadata);
      if (metadata.tenantId) held(stray).customer = 'cus_of_nobody';
      const invoice = await rig.hold(() => rig.mock.renew(stray, 'failed'));
      await done(about('invoice.payment_failed', invoice.id));
      expect(await clockOf(tenantId)).toBeNull();
    }
  });

  it('staff corrected the workspace a hand-made one names, and older events come late: the right one gets it', async () => {
    const wrong = await paidSignup();
    await rig.mock.cancel(wrong.sub);
    const right = await paidSignup();
    await rig.mock.cancel(right.sub);
    const next = byHand(right.sub, 'active', { tenantId: wrong.tenantId });
    held(next).customer = `cus_new_${next}`;
    const failed = await rig.hold(() => rig.mock.renew(next, 'failed'));
    const late = [
      about('invoice.payment_failed', failed.id),
      buildEvent('customer.subscription.updated', held(next)),
    ];
    held(next).metadata = { tenantId: right.tenantId };
    for (const event of late) {
      await done(event);
      expect(await clockOf(wrong.tenantId)).toBeNull();
      expect(await subscriptionsOf(wrong.tenantId)).toHaveLength(1);
      expect(await subscriptionsOf(right.tenantId)).toHaveLength(2);
      expect(await clockOf(right.tenantId)).not.toBeNull();
    }
  });

  it('its own subscriptions are judged whatever Stripe customer they hang on', async () => {
    const { tenantId, sub, next } = await debit();
    held(next).customer = `cus_other_${next}`;
    const invoice = await rig.mock.renew(next, 'failed');
    const since = await clockOf(tenantId);
    expect(since).not.toBeNull();
    await done(about('invoice.paid', invoiceOf(sub)));
    expect(await clockOf(tenantId)).toEqual(since);
    await rig.mock.payInvoice(invoice.id);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it("a subscription of another workspace's customer gets no row, whatever it names", async () => {
    const { tenantId, sub, since } = await overdue();
    await rig.mock.cancel(sub);
    const other = await paidSignup();
    const theirs = byHand(other.sub, 'active', { tenantId });
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await done(buildEvent('customer.subscription.updated', held(theirs)));
    expect(warned.mock.calls.flat().join(' ')).toContain(theirs);
    warned.mockRestore();
    expect(await subscriptionsOf(tenantId)).toHaveLength(1);
    expect(await clockOf(tenantId)).toEqual(since);
  });

  it('more subscriptions than are read: the clock stands, and the log names the workspace', async () => {
    const { tenantId, sub, invoice, since } = await overdue();
    await withConn('migrator', 'platform', async (c) => {
      for (let n = 0; n < 20; n += 1) {
        await c.query(
          `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
           values ($1::uuid, 'standard', $2::uuid, $3, 'canceled')`,
          [newId(), tenantId, byHand(sub, 'canceled')],
        );
      }
    });
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await rig.mock.payInvoice(invoice);
    expect(warned.mock.calls.flat().join(' ')).toContain(tenantId);
    warned.mockRestore();
    expect(await clockOf(tenantId)).toEqual(since);
    // One fewer can be read, and nothing is owed on any of them.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `delete from auth.subscription where id =
           (select id from auth.subscription where reference_id = $1::uuid and
              stripe_subscription_id <> $2 limit 1)`,
        [tenantId, sub],
      ),
    );
    await done(about('invoice.paid', invoice));
    expect(await clockOf(tenantId)).toBeNull();
  });

  it("Stripe's list still shows the paid invoice as open: the event is not done, and its repeat clears", async () => {
    const { tenantId, invoice, since } = await overdue();
    const before = structuredClone(rig.mock.state.invoices.get(invoice));
    await rig.hold(() => rig.mock.payInvoice(invoice));
    const invoices = new Proxy(rig.stripe.invoices, {
      get: (t, k) =>
        k === 'list'
          ? async (p: { status: string }) => ({
              data: p.status === 'open' ? [before] : [],
              has_more: false,
            })
          : Reflect.get(t, k),
    });
    const stripe = new Proxy(rig.stripe, {
      get: (t, k) => (k === 'invoices' ? invoices : Reflect.get(t, k)),
    });
    const event = about('invoice.paid', invoice);
    await expect(onBillingEvent(event, { stripe })).rejects.toThrow(invoice);
    expect(await clockOf(tenantId)).toEqual(since);
    expect(await recorded(event.id)).toBe(false);
    await done(event);
    expect(await clockOf(tenantId)).toBeNull();
  });
});

describe('what an event names', () => {
  it('a second subscription of the customer gets no row and no seats while the workspace runs on one', async () => {
    const { signup, tenantId, sub } = await paidSignup(2);
    for (const metadata of [{}, { signupId: signup.id }, { tenantId }]) {
      const stray = byHand(sub, 'active', metadata as Record<string, string>);
      Object.assign(held(stray).items.data[0] ?? {}, {
        quantity: 9,
        current_period_start: Math.floor(Date.now() / 1000) + 60,
      });
      await done(buildEvent('customer.subscription.updated', held(stray)));
      await done(buildEvent('customer.subscription.deleted', held(stray)));
      expect(await subscriptionsOf(tenantId)).toMatchObject([
        { stripe_subscription_id: sub, status: 'active', seats: 2 },
      ]);
    }
    // Its own one still follows Stripe, the end included.
    await rig.mock.setQuantity(sub, 4);
    expect(await subscriptionsOf(tenantId)).toMatchObject([{ status: 'active', seats: 4 }]);
    await rig.mock.cancel(sub);
    expect(await subscriptionsOf(tenantId)).toMatchObject([{ status: 'canceled' }]);
  });

  it('an invoice without a subscription is done without asking Stripe, also when none runs', async () => {
    const { tenantId, sub, since } = await overdue();
    await rig.mock.cancel(sub);
    const { customer } = held(sub);
    const stripe = new Proxy(rig.stripe, {
      get: (_, k) => {
        throw new Error(`Stripe was asked: ${String(k)}`);
      },
    });
    for (const type of [
      'invoice.payment_failed',
      'invoice.paid',
      'invoice.voided',
      'invoice.marked_uncollectible',
    ]) {
      const base = type === 'invoice.payment_failed' ? type : 'invoice.paid';
      const event = buildEvent(type, { ...fixture(base).data.object, customer, parent: null });
      expect(await onBillingEvent(event, { stripe }), type).toBe(true);
      expect(await clockOf(tenantId), type).toEqual(since);
    }
  });

  it('a signup named in metadata that is no id of ours is nobody: the event is done, not a failure', async () => {
    const { sub } = await paidSignup();
    const stray = byHand(sub, 'active', { signupId: 'no-signup-of-ours' });
    held(stray).customer = 'cus_of_nobody';
    await done(buildEvent('customer.subscription.updated', held(stray)));
    const invoice = await rig.hold(() => rig.mock.renew(stray, 'failed'));
    await done(about('invoice.payment_failed', invoice.id));
  });
});

describe('a subscription that Stripe says does not exist', () => {
  const claimOf = async (event: string) =>
    (
      await withConn('migrator', 'platform', (c) =>
        c.query(
          'select tries::int, claimed_at from platform.billing_event_claims where event_id = $1',
          [event],
        ),
      )
    )[0];

  it('fails the event each time, open and to be seen, and it is done once the subscription is there', async () => {
    const { sub } = await paidSignup();
    const paid = await rig.hold(() => rig.mock.renew(sub, 'paid'));
    for (const type of ['invoice.paid', 'invoice.payment_failed', 'invoice.voided']) {
      const missing = `sub_${crypto.randomUUID().replaceAll('-', '')}`;
      const event = buildEvent(type, {
        ...structuredClone(rig.mock.state.invoices.get(paid.id)),
        parent: { type: 'subscription_details', subscription_details: { subscription: missing } },
      });
      for (const tries of [1, 2, 3]) {
        expect((await rig.post(event)).status, type).toBe(500);
        expect(await claimOf(event.id), type).toEqual({ tries, claimed_at: null });
      }
      const rows = await withConn('migrator', 'platform', (c) =>
        c.query('select 1 from platform.revenue_entries where source_id = $1', [paid.id]),
      );
      expect(rows, type).toEqual([]);
      const there = {
        ...structuredClone(held(sub)),
        id: missing,
        metadata: {},
        status: 'canceled',
      };
      rig.mock.state.subscriptions.set(missing, there);
      await done(event);
      expect(await claimOf(event.id), type).toBeUndefined();
    }
  });
});

describe('the note of a paid invoice', () => {
  it('is written with the end of the event or not at all: a failure told late starts no clock', async () => {
    const { tenantId, sub } = await paidSignup();
    const invoice = await rig.hold(() => rig.mock.renew(sub, 'paid'));
    const event = about('invoice.paid', invoice.id);
    const platform = new Proxy(platformApi(), {
      get: (t, k) =>
        k === 'billing_event_done'
          ? () => Promise.reject(new Error('the database went away'))
          : Reflect.get(t, k),
    });
    await expect(onBillingEvent(event, { stripe: rig.stripe, platform })).rejects.toThrow(
      'went away',
    );
    // Not done, so it comes again, and then leaves its note.
    expect(await recorded(event.id)).toBe(false);
    await done(event);
    const noted = await platformApi().billing_event_state('', sub, new Date());
    expect(noted.paidInvoiceId).toBe(invoice.id);
    await done(about('invoice.payment_failed', invoice.id));
    expect(await clockOf(tenantId)).toBeNull();
  });
});

describe('a run that was taken over', () => {
  it('is not answered as processed: the event is the other run’s, and the sender comes again', async () => {
    const { tenantId, sub } = await paidSignup();
    const invoice = await rig.hold(() => rig.mock.renew(sub, 'failed'));
    const event = about('invoice.payment_failed', invoice.id);
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const finish = vi.fn(async (_event: string, _token: string) => false);
    const platform = new Proxy(platformApi(), {
      get: (t, k) => (k === 'billing_event_finish' ? finish : Reflect.get(t, k)),
    });
    await expect(onBillingEvent(event, { stripe: rig.stripe, platform })).rejects.toMatchObject({
      status: 409,
    });
    expect(warned.mock.calls.flat().join(' ')).toContain(event.id);
    warned.mockRestore();
    expect(await recorded(event.id)).toBe(false);
    // Its work was done, and is safe to do again.
    expect(await clockOf(tenantId)).not.toBeNull();
    // The other run ends it. An event that stays open is an alert of the platform after an hour,
    // which the tests of the alerts read in this same database.
    const [id, token] = finish.mock.calls[0] ?? ['', ''];
    expect(id).toBe(event.id);
    expect(await platformApi().billing_event_finish(id, token)).toBe(true);
  });
});
