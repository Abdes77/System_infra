// A paid invoice stops the clock of an overdue workspace only when nothing is owed any more
// (`nothingOwed` of src/billing/events.ts; follow-up of TUI08S12c): an extra invoice of the same
// subscription does not; the payment of what is owed does, however it was paid. An invoice made by hand
// without a subscription changes and holds no clock (docs/DECISIONS.md, "Chain F repairs 24"). Stripe is asked only while a clock runs, and when it does not answer the
// event comes again. Stripe is the stand-in, no live call.
import { platformApi } from '@erp/db';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { HANDLED_EVENTS, subscriptionFields } from '../../src/billing/events.ts';
import { subscriptionRow } from '../../src/billing/store.ts';
import { EVENT_READ } from '../../src/billing/stripe.ts';
import { ensureCrmTemplate } from '../signup/support.ts';
import {
  everythingOf,
  type OnceRig,
  onceRig,
  paySession,
  sessionAt,
  sessionEvent,
  straySession,
  subscriptionAt,
  tenantOf,
  workspaceSession,
} from './once-support.ts';
import { buildEvent, ensureStandardPlan, startSignup } from './support.ts';

let rig: OnceRig;
beforeAll(async () => {
  rig = await onceRig();
  await ensureStandardPlan();
  await ensureCrmTemplate();
}, 60_000);
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await rig?.close();
});

const nowSeconds = (): number => Math.floor(Date.now() / 1000);
const DAY = 86_400;

interface Customer {
  signup: Awaited<ReturnType<typeof startSignup>>;
  tenantId: string;
  email: string;
  sub: string;
  customer: string;
}

/** A workspace that runs on a paid subscription. */
async function paidWorkspace(): Promise<Customer> {
  const signup = await startSignup(1);
  const session = await straySession(rig, signup);
  const sub = await paySession(rig, session);
  expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
  const customer = subscriptionAt(rig, sub).customer as string;
  return { signup, tenantId: await tenantOf(signup.id), email: signup.email, sub, customer };
}

/** The start of the debt of the workspace, or null while its clock does not run. */
const clockOf = async (tenantId: string): Promise<Date | null> =>
  (await everythingOf(tenantId)).past_due_since as Date | null;

const invoiceAt = (id: string): Stripe.Invoice => {
  const all = [...rig.mock.state.invoices.values()] as unknown as Stripe.Invoice[];
  const invoice = all.find((one) => one.id === id);
  if (!invoice) throw new Error(`no invoice ${id}`);
  return invoice;
};

/** An event of the invoice as it is now, `seconds` from now. */
const eventOf = (
  id: string,
  outcome: 'paid' | 'payment_failed' | 'voided' | 'marked_uncollectible',
  seconds = 0,
): Stripe.Event =>
  ({
    ...buildEvent('invoice.paid', invoiceAt(id)),
    type: `invoice.${outcome}`,
    created: nowSeconds() + seconds,
  }) as unknown as Stripe.Event;

type Change = Partial<Record<keyof Stripe.Invoice, unknown>>;
/** An invoice of the customer: of the subscription `sub`, or of none. It has no event of its own. */
async function invoice(of: Customer, change: Change = {}, sub: string | null = of.sub) {
  const res = await fetch(`${rig.mock.url}/mock/invoices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      customer: of.customer,
      currency: 'eur',
      amount_excluding_tax: 1000,
      status: 'open',
    }),
  });
  expect(res.status).toBe(200);
  const { id } = (await res.json()) as { id: string };
  Object.assign(invoiceAt(id), {
    ...(sub
      ? {
          parent: {
            type: 'subscription_details',
            quote_details: null,
            subscription_details: { subscription: sub, metadata: {} },
          },
        }
      : {}),
    ...change,
  });
  return id;
}

/** Marks the invoice as paid at Stripe, and answers its event. */
function pay(id: string, seconds = 0, how: Change = {}): Stripe.Event {
  const one = invoiceAt(id);
  Object.assign(one, {
    status: 'paid',
    amount_paid: one.amount_due,
    amount_remaining: 0,
    ...how,
  });
  return eventOf(id, 'paid', seconds);
}

/** A workspace whose renewal failed a minute ago: its clock runs, and `owed` is the open invoice. */
async function overdue(): Promise<Customer & { owed: string; since: Date }> {
  const made = await paidWorkspace();
  let owed = '';
  await rig.hold(async () => {
    owed = ((await rig.mock.renew(made.sub, 'failed')) as { id: string }).id;
  });
  expect(await rig.post(eventOf(owed, 'payment_failed', -60))).toBe(200);
  const since = await clockOf(made.tenantId);
  if (!since) throw new Error('the clock does not run');
  return { ...made, owed, since };
}

/** Stripe's status of the subscription. */
const says = (sub: string, status: Stripe.Subscription.Status) =>
  Object.assign(subscriptionAt(rig, sub), { status });

/** What Stripe is asked for from now on: each call with its bound. */
function reads() {
  const { subscriptions, invoices } = rig.stripe;
  return {
    retrieve: vi.spyOn(subscriptions, 'retrieve'),
    list: vi.spyOn(subscriptions, 'list'),
    invoices: vi.spyOn(invoices, 'list'),
  };
}

describe('the main invoice is unpaid', () => {
  it('an extra invoice of the subscription is paid: the clock runs on; the main one stops it', async () => {
    const { tenantId, owed, since, ...of } = await overdue();
    const extra = await invoice({ tenantId, ...of });
    expect(await rig.post(pay(extra, -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    says(of.sub, 'active');
    expect(await rig.post(pay(owed, -20))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('Stripe gave up on it and wrote it off: an extra payment stops nothing, its own does', async () => {
    const { tenantId, owed, since, ...of } = await overdue();
    Object.assign(invoiceAt(owed), {
      status: 'uncollectible',
      status_transitions: { marked_uncollectible_at: nowSeconds() },
    });
    says(of.sub, 'active');
    expect(await rig.post(pay(await invoice({ tenantId, ...of }), -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    expect(await rig.post(pay(owed, -20))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('a one-off invoice without a subscription is paid: the clock runs on', async () => {
    const { tenantId, since, ...of } = await overdue();
    expect(await rig.post(pay(await invoice({ tenantId, ...of }, {}, null), -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
  });

  it('two are owed and paid at the same moment: the clock stops; with one of them it runs on', async () => {
    const { tenantId, owed, since, ...of } = await overdue();
    const second = await invoice({ tenantId, ...of });
    const first = pay(owed, -30);
    expect(await rig.post(first)).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    const last = pay(second, -30);
    says(of.sub, 'active');
    const again = { ...first, id: `${first.id}_again` };
    expect(await Promise.all([rig.post(last), rig.post(again)])).toEqual([200, 200]);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('the subscription is unpaid and its later invoices are drafts: only the newest one settles it', async () => {
    const { tenantId, owed, since, ...of } = await overdue();
    const newest = await invoice({ tenantId, ...of }, { status: 'draft' });
    says(of.sub, 'unpaid').latest_invoice = newest;
    expect(await rig.post(pay(owed, -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    // Its status changes a moment later than the invoice.
    expect(await rig.post(pay(newest, -20))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });
});

describe('nothing is owed any more', () => {
  it('Stripe still calls the subscription past due, and the paid invoice is its newest: the clock stops', async () => {
    const { tenantId, owed, sub } = await overdue();
    expect(subscriptionAt(rig, sub)).toMatchObject({ status: 'past_due', latest_invoice: owed });
    expect(await rig.post(pay(owed, -30))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('staff marked it as paid outside Stripe: the clock stops', async () => {
    const { tenantId, owed, sub } = await overdue();
    says(sub, 'active');
    // Stripe sends the same event, with nothing paid through it.
    expect(await rig.post(pay(owed, -30, { amount_paid: 0 }))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it.each([true, false])(
    'staff void the debt, the customer having paid by another invoice (%s: at Stripe the subscription is active already): the clock stops',
    async (active) => {
      const { tenantId, owed, since, ...of } = await overdue();
      if (active) says(of.sub, 'active');
      expect(await rig.post(pay(await invoice({ tenantId, ...of }, {}, null), -30))).toBe(200);
      expect(await clockOf(tenantId)).toEqual(since);
      const another = await invoice({ tenantId, ...of });
      // Open still at the end, and no debt of the workspace.
      await invoice({ tenantId, ...of }, {}, null);
      const voided = (id: string, seconds: number) => {
        Object.assign(invoiceAt(id), { status: 'void' });
        return { ...eventOf(id, 'paid', seconds), type: 'invoice.voided' };
      };
      expect(await rig.post(voided(owed, -25))).toBe(200);
      expect(await clockOf(tenantId), 'another one is owed').toEqual(since);
      says(of.sub, 'active');
      expect(await rig.post(voided(another, -20))).toBe(200);
      expect(await clockOf(tenantId)).toBeNull();
    },
  );

  it('it is voided before its failed payment is told: no clock starts', async () => {
    const made = await paidWorkspace();
    const [id, other] = [await invoice(made), await invoice(made)];
    Object.assign(invoiceAt(id), { status: 'void' });
    expect(await rig.post(eventOf(id, 'voided', 2))).toBe(200);
    expect(await rig.post(eventOf(id, 'payment_failed', 1))).toBe(200);
    expect(await clockOf(made.tenantId)).toBeNull();
    // Nor while the subscription is overdue for another one, whose own failure is still to come.
    says(made.sub, 'past_due');
    const later = { ...eventOf(id, 'payment_failed', 1), id: `evt_later_${id}` };
    expect(await rig.post(later)).toBe(200);
    expect(await clockOf(made.tenantId)).toBeNull();
    says(made.sub, 'active');
    // Another one that failed at the same time still counts.
    expect(await rig.post(eventOf(other, 'payment_failed', 1))).toBe(200);
    expect(await clockOf(made.tenantId)).not.toBeNull();
  });

  // Changed by the join with chain F repairs 14 (review R14, S1): the event is heard, and Stripe's
  // reason says who wrote the invoice off.
  it('it is written off: that is heard, and it is still owed at the next payment unless staff forgave it by hand', async () => {
    expect([...HANDLED_EVENTS]).toContain('invoice.marked_uncollectible');
    const { tenantId, owed, since, ...of } = await overdue();
    Object.assign(invoiceAt(owed), {
      status: 'uncollectible',
      status_transitions: { marked_uncollectible_at: nowSeconds() },
    });
    says(of.sub, 'active');
    expect(await rig.post(pay(await invoice({ tenantId, ...of }), -20))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    // Stripe gave it up by itself after its last try: still owed. Forgiven by hand: no debt.
    for (const [seconds, reason, stops] of [
      [-15, 'max_payment_attempts', false],
      [-10, 'payment_not_received', false],
      [-5, 'user_forgiven', true],
    ] as const) {
      Object.assign(invoiceAt(owed), { status_details: { uncollectible: { reason } } });
      expect(await rig.post(pay(await invoice({ tenantId, ...of }), seconds))).toBe(200);
      expect(await clockOf(tenantId), reason).toEqual(stops ? null : since);
    }
  });

  it('one written off long before is owed all the same, until staff forgive it', async () => {
    const { tenantId, owed, since, sub, ...of } = await overdue();
    const old = await invoice(
      { tenantId, sub, ...of },
      {
        status: 'uncollectible',
        status_transitions: { marked_uncollectible_at: nowSeconds() - 90 * DAY },
      },
    );
    says(sub, 'active');
    expect(await rig.post(pay(owed, -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    Object.assign(invoiceAt(old), {
      status_details: { uncollectible: { reason: 'user_forgiven' } },
    });
    expect(await rig.post(eventOf(old, 'marked_uncollectible', -20))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it.each([
    ['was made a moment ago and is not tried yet', { attempted: false }, false],
    ['is sent and due next week', { attempted: false, due_date: nowSeconds() + 7 * DAY }, false],
    ['was sent and due yesterday', { attempted: false, due_date: nowSeconds() - DAY }, true],
  ])('another open invoice %s', async (_, change, runs) => {
    const { tenantId, owed, sub, ...of } = await overdue();
    await invoice({ tenantId, sub, ...of }, change);
    says(sub, 'active');
    expect(await rig.post(pay(owed, -30))).toBe(200);
    expect((await clockOf(tenantId)) !== null).toBe(runs);
  });

  it('a one-off invoice that failed starts no clock, and its payment changes none', async () => {
    const made = await paidWorkspace();
    const id = await invoice(made, {}, null);
    expect(await rig.post(eventOf(id, 'payment_failed', -60))).toBe(200);
    expect(await clockOf(made.tenantId)).toBeNull();
    expect(await rig.post(pay(id, -30))).toBe(200);
    expect(await clockOf(made.tenantId)).toBeNull();
  });
});

describe('the subscription changes while the clock runs', () => {
  /** The event of the subscription as it is now; Stripe made it after those that made the workspace. */
  const updated = (sub: string, seconds: number): Stripe.Event =>
    ({
      ...buildEvent('customer.subscription.updated', subscriptionAt(rig, sub)),
      created: nowSeconds() + seconds,
    }) as unknown as Stripe.Event;

  it('the customer paid by another invoice, and staff void the old one afterwards: the clock stops', async () => {
    const { tenantId, owed, since, ...of } = await overdue();
    expect(await rig.post(pay(await invoice({ tenantId, ...of }, {}, null), -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    Object.assign(invoiceAt(owed), { status: 'void' });
    says(of.sub, 'active');
    expect(await rig.post(updated(of.sub, 1))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('it is paid up a moment later than its invoice, and the next one is a draft already: the clock stops', async () => {
    const { tenantId, owed, since, ...of } = await overdue();
    const newest = await invoice({ tenantId, ...of }, { status: 'draft' });
    subscriptionAt(rig, of.sub).latest_invoice = newest;
    expect(await rig.post(pay(owed, -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    says(of.sub, 'active');
    expect(await rig.post(updated(of.sub, 1))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('something is owed still of the subscription: the clock runs on', async () => {
    const { tenantId, owed, since, ...of } = await overdue();
    // Still past due; then active by a newer invoice, with the old one open.
    expect(await rig.post(updated(of.sub, 1))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    says(of.sub, 'active');
    expect(await rig.post(updated(of.sub, 2))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    const another = await invoice({ tenantId, ...of });
    Object.assign(invoiceAt(owed), { status: 'void' });
    expect(await rig.post(updated(of.sub, 3))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    Object.assign(invoiceAt(another), { status: 'void' });
    expect(await rig.post(updated(of.sub, 4))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('the signup was paid twice: the second customer owes nothing, which says nothing about the debt', async () => {
    const { tenantId, since, signup, customer } = await overdue();
    const second = await paySession(rig, await straySession(rig, signup));
    const { status, customer: theirs, latest_invoice } = subscriptionAt(rig, second);
    expect(status).toBe('active');
    expect(theirs).not.toBe(customer);
    // Told before the event of its session, which cancels it; then its invoice is voided.
    expect(await rig.post(updated(second, 1))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    const id = latest_invoice as string;
    Object.assign(invoiceAt(id), { status: 'void' });
    expect(await rig.post(eventOf(id, 'voided', 2))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
  });

  it('Stripe does not answer about the debt: not 2xx, and delivered again the clock stops', async () => {
    const { tenantId, owed, since, sub } = await overdue();
    Object.assign(invoiceAt(owed), { status: 'void' });
    says(sub, 'active');
    const event = updated(sub, 1);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    reads().invoices.mockRejectedValue(new Error('no answer'));
    expect(await rig.post(event)).toBeGreaterThanOrEqual(500);
    expect(await clockOf(tenantId)).toEqual(since);
    vi.restoreAllMocks();
    expect(await rig.post(event)).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('no clock runs: its invoices are not asked for, and a failure from before still counts', async () => {
    const made = await paidWorkspace();
    const asked = reads();
    expect(await rig.post(updated(made.sub, 1))).toBe(200);
    expect(asked.invoices).not.toHaveBeenCalled();
    const id = await invoice(made);
    expect(await rig.post(eventOf(id, 'payment_failed', -5))).toBe(200);
    expect(await clockOf(made.tenantId)).not.toBeNull();
  });
});

describe('the subscription has ended', () => {
  it('its last debt is paid: the clock stops, and not before', async () => {
    const { tenantId, owed, since, ...of } = await overdue();
    const second = await invoice({ tenantId, ...of });
    for (const event of await rig.hold(() => rig.mock.cancel(of.sub))) {
      expect(await rig.post(event)).toBe(200);
    }
    expect(await rig.post(pay(second, -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    expect(await rig.post(pay(owed, -20))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('and the workspace bought another: from the attach on the old debt does not hold the clock', async () => {
    const { tenantId, owed, ...of } = await overdue();
    for (const event of await rig.hold(() => rig.mock.cancel(of.sub))) {
      expect(await rig.post(event)).toBe(200);
    }
    expect(await clockOf(tenantId)).not.toBeNull();
    const session = await workspaceSession(rig, { tenantId, email: of.email }, of.customer);
    await paySession(rig, session);
    expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
    const sub = sessionAt(rig, session).subscription as string;
    expect(await rig.post(pay(await invoice({ tenantId, ...of }, {}, sub), 30))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
    expect(invoiceAt(owed).status).toBe('open');
  });

  it.each([1, -1])(
    'its first invoice stops the clock, told before or after the Checkout (%s)',
    async (way) => {
      const { tenantId, ...of } = await overdue();
      for (const event of await rig.hold(() => rig.mock.cancel(of.sub))) {
        expect(await rig.post(event)).toBe(200);
      }
      const session = await workspaceSession(rig, { tenantId, email: of.email }, of.customer);
      const sent = await rig.hold(() => rig.mock.pay(session));
      sent.sort((a, b) => way * a.type.localeCompare(b.type));
      expect(sent.map((event) => event.type)).toContain('invoice.paid');
      for (const event of sent) expect(await rig.post(event)).toBe(200);
      expect(await clockOf(tenantId)).toBeNull();
    },
  );
});

describe('Stripe gave up on the subscription (`unpaid`), and its newest invoice is a draft', () => {
  /** The customer paid the open invoice since; nobody will be asked to pay the draft. */
  async function givenUp() {
    const made = await overdue();
    const draft = await invoice(made, { status: 'draft' });
    says(made.sub, 'unpaid').latest_invoice = draft;
    const updated = {
      ...buildEvent('customer.subscription.updated', subscriptionAt(rig, made.sub)),
      created: nowSeconds() + 1,
    };
    expect(await rig.post(updated)).toBe(200);
    return made;
  }
  /** Buys another one, whose events are delivered; answers its id. */
  async function buyAnother({ tenantId, email, customer }: Customer): Promise<string> {
    const session = await workspaceSession(rig, { tenantId, email }, customer);
    await paySession(rig, session);
    expect(await rig.post(await sessionEvent(rig, session))).toBe(200);
    return sessionAt(rig, session).subscription as string;
  }

  it('the workspace bought another and paid it: the draft holds no clock, and none starts for it', async () => {
    const made = await givenUp();
    expect(await rig.post(pay(made.owed, -30))).toBe(200);
    expect(await clockOf(made.tenantId), 'nothing else runs').toEqual(made.since);
    const another = await buyAnother(made);
    expect(await clockOf(made.tenantId)).toBeNull();
    // A failure of the old one, told late: its invoice is paid.
    const other = await invoice(made, { status: 'paid' });
    expect(await rig.post(eventOf(other, 'payment_failed', 2))).toBe(200);
    expect(await clockOf(made.tenantId)).toBeNull();
    expect(await rig.post(pay(await invoice(made, {}, another), 30))).toBe(200);
    expect(await clockOf(made.tenantId)).toBeNull();
  });

  it('it bought another and paid it, but the open invoice of the old one not: still owed', async () => {
    const made = await givenUp();
    const another = await buyAnother(made);
    expect(await clockOf(made.tenantId)).toEqual(made.since);
    expect(await rig.post(pay(await invoice(made, {}, another), 30))).toBe(200);
    expect(await clockOf(made.tenantId)).toEqual(made.since);
    expect(await rig.post(pay(made.owed, 40))).toBe(200);
    expect(await clockOf(made.tenantId)).toBeNull();
  });

  it('it runs on another one that nobody paid: the clock stays', async () => {
    const made = await givenUp();
    const another = await buyAnother(made);
    for (const one of rig.mock.state.invoices.values()) {
      const { parent } = one as unknown as Stripe.Invoice;
      if (parent?.subscription_details?.subscription === another) Object.assign(one, { total: 0 });
    }
    expect(await rig.post(pay(made.owed, 40))).toBe(200);
    expect(await clockOf(made.tenantId)).toEqual(made.since);
  });
});

describe('the workspace runs on more than one subscription', () => {
  /** An overdue workspace, and a subscription that staff made by hand beside the one it bought. */
  async function besideOverdue(sameCustomer: boolean) {
    const made = await overdue();
    const id = `sub_beside_${made.sub}`;
    const customer = sameCustomer ? made.customer : `cus_beside_${made.customer}`;
    const payer = structuredClone(rig.mock.state.customers.get(made.customer));
    rig.mock.state.customers.set(customer, { ...payer, id: customer } as never);
    const from = subscriptionAt(rig, made.sub);
    const beside = { ...structuredClone(from), id, customer, metadata: {}, status: 'active' };
    rig.mock.state.subscriptions.set(id, beside as never);
    const row = subscriptionRow(made.tenantId, 'standard', subscriptionFields(beside as never));
    const { token } = await platformApi().billing_event_state('', id, new Date());
    const how = { planKey: null, token, asOf: null, beside: true };
    expect(await platformApi().billing_subscription_save(row, how)).toBe('saved');
    return { ...made, beside: id, theirs: { ...made, customer } };
  }

  it.each([
    ['of the same customer', true],
    ['of another customer', false],
  ])(
    'the renewal of the one beside (%s) is paid: the clock runs on until the debt is paid',
    async (_, same) => {
      const { tenantId, owed, since, sub, beside, theirs } = await besideOverdue(same);
      expect(await rig.post(pay(await invoice(theirs, {}, beside), -30))).toBe(200);
      expect(await clockOf(tenantId)).toEqual(since);
      // Nor does an invoice without a subscription, or the other one being paid up at Stripe.
      expect(await rig.post(pay(await invoice(theirs, {}, null), -28))).toBe(200);
      const updated = {
        ...buildEvent('customer.subscription.updated', subscriptionAt(rig, beside)),
        created: nowSeconds() + 1,
      };
      expect(await rig.post(updated)).toBe(200);
      expect(await clockOf(tenantId)).toEqual(since);
      // Stripe calls it active already, and its invoice is still open: that is a debt too.
      says(sub, 'active');
      expect(await rig.post(pay(await invoice(theirs, {}, beside), -25))).toBe(200);
      expect(await clockOf(tenantId)).toEqual(since);
      expect(await rig.post(pay(owed, -20))).toBe(200);
      expect(await clockOf(tenantId)).toBeNull();
    },
  );

  it('the one it bought is paid and the one beside is overdue: the clock runs on until that is paid', async () => {
    const { tenantId, owed, since, sub, beside, theirs } = await besideOverdue(false);
    const second = await invoice(theirs, {}, beside);
    says(beside, 'past_due').latest_invoice = second;
    says(sub, 'active');
    expect(await rig.post(pay(owed, -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    expect(await rig.post(pay(second, -20))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('the one it bought is unpaid with a draft, and only the one beside is paid: the clock stays', async () => {
    const { tenantId, owed, since, sub, beside, theirs, ...of } = await besideOverdue(true);
    const draft = await invoice({ tenantId, sub, ...of }, { status: 'draft' });
    says(sub, 'unpaid').latest_invoice = draft;
    expect(await rig.post(pay(await invoice(theirs, {}, beside), -30))).toBe(200);
    expect(await rig.post(pay(owed, -20))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    // Staff void the draft, since the one they made takes its place.
    Object.assign(invoiceAt(draft), { status: 'void' });
    expect(await rig.post(eventOf(draft, 'voided', -10))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('the one beside has ended with a debt: that holds up no payment of the one it runs on', async () => {
    const { tenantId, owed, beside, theirs } = await besideOverdue(false);
    await invoice(theirs, {}, beside);
    for (const event of await rig.hold(() => rig.mock.cancel(beside))) {
      expect(await rig.post(event)).toBe(200);
    }
    expect(await rig.post(pay(owed, -20))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it.each([
    ['has ended at Stripe, which was not told here yet', 'canceled'],
    ['is not known at Stripe any more', null],
  ] as const)('the one beside %s: its debt holds up no payment', async (_, status) => {
    const { tenantId, owed, since, beside, theirs } = await besideOverdue(false);
    await invoice(theirs, {}, beside);
    expect(await rig.post(pay(owed, -20))).toBe(200);
    expect(await clockOf(tenantId), 'it is current, and owed').toEqual(since);
    if (status) says(beside, status);
    else rig.mock.state.subscriptions.delete(beside);
    expect(await rig.post(eventOf(owed, 'paid', -19))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('no answer about the one beside: the event fails, and stops the clock when it comes again', async () => {
    const { tenantId, owed, since, beside } = await besideOverdue(true);
    const event = pay(owed, -20);
    const ask = rig.stripe.subscriptions.retrieve.bind(rig.stripe.subscriptions);
    const { retrieve } = reads();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    retrieve.mockImplementation((id, ...more) =>
      id === beside ? (Promise.reject(new Error('no answer')) as never) : ask(id, ...more),
    );
    expect(await rig.post(event)).toBeGreaterThanOrEqual(500);
    expect(await clockOf(tenantId)).toEqual(since);
    vi.restoreAllMocks();
    expect(await rig.post(event)).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  /** Staff cancel the subscription at Stripe; each event is delivered. */
  async function cancelled(sub: string) {
    for (const event of await rig.hold(() => rig.mock.cancel(sub))) {
      expect(await rig.post(event)).toBe(200);
    }
  }

  it('the customer paid, and staff cancel the unpaid one beside only then: the clock stops', async () => {
    const { tenantId, owed, since, sub, beside, theirs } = await besideOverdue(true);
    says(beside, 'past_due').latest_invoice = await invoice(theirs, {}, beside);
    says(sub, 'active');
    expect(await rig.post(pay(owed, -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    await cancelled(beside);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('the same when Stripe does not have the one beside any more: it is ended here, and the clock stops', async () => {
    const { tenantId, owed, since, sub, beside, theirs } = await besideOverdue(true);
    says(beside, 'past_due').latest_invoice = await invoice(theirs, {}, beside);
    says(sub, 'active');
    expect(await rig.post(pay(owed, -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    const event = {
      ...buildEvent('customer.subscription.updated', subscriptionAt(rig, beside)),
      created: nowSeconds() + 1,
    };
    rig.mock.state.subscriptions.delete(beside);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await rig.post(event)).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('staff cancel the one beside while the one it bought is unpaid, or the only one: the clock runs on', async () => {
    const { tenantId, since, sub, beside } = await besideOverdue(true);
    await cancelled(beside);
    expect(await clockOf(tenantId)).toEqual(since);
    await cancelled(sub);
    expect(await clockOf(tenantId)).toEqual(since);
  });

  it.each(['canceled', null] as const)(
    'one ends, and the one left is over at Stripe too (%s; not told here yet): the clock runs on, nothing fails',
    async (status) => {
      const { tenantId, since, sub, beside } = await besideOverdue(true);
      if (status) says(beside, status);
      else rig.mock.state.subscriptions.delete(beside);
      await cancelled(sub);
      expect(await clockOf(tenantId)).toEqual(since);
    },
  );
});

// What Stripe really sends for a card declined on the payment page is NOT verified (check 9.TUI08-1).
describe('the first payment of a new subscription is declined', () => {
  /** A customer whose subscription was cancelled, and a new one whose first payment fails. */
  async function returning(status: Stripe.Subscription.Status = 'incomplete') {
    const made = await paidWorkspace();
    for (const event of await rig.hold(() => rig.mock.cancel(made.sub))) {
      expect(await rig.post(event)).toBe(200);
    }
    const next = `sub_next_${made.sub}`;
    const from = structuredClone(subscriptionAt(rig, made.sub));
    const fresh = { id: next, status, canceled_at: null, ended_at: null };
    rig.mock.state.subscriptions.set(next, { ...from, ...fresh } as never);
    const first = await invoice(made, { billing_reason: 'subscription_create' }, next);
    return { ...made, next, first };
  }
  const told = (sub: string) => ({
    ...buildEvent('customer.subscription.updated', subscriptionAt(rig, sub)),
    created: nowSeconds() + 1,
  });

  it('a subscription without a row: no clock starts, however often it is told', async () => {
    const { tenantId, first } = await returning();
    for (const seconds of [1, 2, -30]) {
      expect(await rig.post(eventOf(first, 'payment_failed', seconds))).toBe(200);
    }
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('told by its own event it gets no row; nor does a clock start for one with a row of an older build', async () => {
    const { tenantId, sub, next, first } = await returning();
    expect(await rig.post(told(next))).toBe(200);
    const rowsOf = async () =>
      ((await everythingOf(tenantId)).subscriptions as Record<string, unknown>[]).map((r) => [
        r.stripe_subscription_id,
        r.status,
      ]);
    expect(await rowsOf()).toEqual([[sub, 'canceled']]);
    const { token } = await platformApi().billing_event_state('', next, new Date());
    const fields = subscriptionFields(subscriptionAt(rig, next));
    const row = subscriptionRow(tenantId, 'standard', fields);
    const how = { planKey: null, token, asOf: null, beside: false };
    expect(await platformApi().billing_subscription_save(row, how)).toBe('saved');
    expect(await rowsOf()).toContainEqual([next, 'incomplete']);
    expect(await rig.post(eventOf(first, 'payment_failed', 2))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('a later payment of it, or the first one of a subscription in use, still starts the clock', async () => {
    const later = await returning('past_due');
    const renewal = await invoice(later, { billing_reason: 'subscription_cycle' }, later.next);
    expect(await rig.post(eventOf(renewal, 'payment_failed', 1))).toBe(200);
    expect(await clockOf(later.tenantId)).not.toBeNull();
    // A bank debit that is refused after the subscription went into use.
    const used = await returning('active');
    expect(await rig.post(told(used.next))).toBe(200);
    expect(await rig.post(eventOf(used.first, 'payment_failed', 2))).toBe(200);
    expect(await clockOf(used.tenantId)).not.toBeNull();
  });
});

describe('the reads at Stripe', () => {
  it('every page of a list is read: the owed invoice is not among the newest hundred', async () => {
    const { tenantId, owed, since, ...of } = await overdue();
    for (let n = 0; n < 101; n += 1) await invoice({ tenantId, ...of }, { attempted: false });
    says(of.sub, 'active');
    const extra = await invoice({ tenantId, ...of });
    const asked = reads();
    expect(await rig.post(pay(extra, -30))).toBe(200);
    expect(await clockOf(tenantId)).toEqual(since);
    expect(asked.invoices).toHaveBeenCalledTimes(3);
    expect(await rig.post(pay(owed, -20))).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('all pages together have the time of one read: over it, not 2xx, and the clock runs', async () => {
    const { tenantId, owed, since, sub } = await overdue();
    says(sub, 'active');
    const event = pay(owed, -30);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const start = Date.now();
    let now = start;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const list = vi.spyOn(rig.stripe.invoices, 'list').mockImplementation((async (
      asked: Stripe.InvoiceListParams,
    ) => {
      if (asked.status !== 'open') return { data: [], has_more: false };
      // Seven pages of four seconds each.
      now += 4000;
      const has_more = now < start + 28_000;
      return { data: [{ id: `in_page_${now}`, attempted: false }], has_more };
    }) as never);
    expect(await rig.post(event)).toBeGreaterThanOrEqual(500);
    const bounds = list.mock.calls.filter(([asked]) => asked?.status === 'open').map((c) => c[1]);
    expect(bounds).toEqual(
      [10_000, 6000, 2000].map((timeout) => ({ timeout, maxNetworkRetries: 0 })),
    );
    expect(await clockOf(tenantId)).toEqual(since);
    vi.restoreAllMocks();
    expect(await rig.post(event)).toBe(200);
    expect(await clockOf(tenantId)).toBeNull();
  });

  it('none while no clock runs', async () => {
    const made = await paidWorkspace();
    const asked = reads();
    for (const sub of [made.sub, null]) {
      expect(await rig.post(pay(await invoice(made, {}, sub)))).toBe(200);
    }
    // Also not when it is late.
    expect(await rig.post(pay(await invoice(made), -3600))).toBe(200);
    for (const read of Object.values(asked)) expect(read).not.toHaveBeenCalled();
    expect(await clockOf(made.tenantId)).toBeNull();
  });

  it('four while it runs, each bounded: the subscription, its open and its written-off invoices, then whether it is over; none for a one-off', async () => {
    const { tenantId, owed, ...of } = await overdue();
    const oneOff = await invoice({ tenantId, ...of }, {}, null);
    const asked = reads();
    const lists = (whose: object) =>
      ['open', 'uncollectible'].map((status) => [{ ...whose, status, limit: 100 }, EVENT_READ]);
    expect(await rig.post(pay(oneOff, -30))).toBe(200);
    for (const read of Object.values(asked)) expect(read).not.toHaveBeenCalled();
    expect(await rig.post(pay(owed, -20))).toBe(200);
    const one = [of.sub, {}, EVENT_READ];
    expect(asked.retrieve.mock.calls).toEqual([one, one]);
    expect(asked.list).not.toHaveBeenCalled();
    expect(asked.invoices.mock.calls).toEqual(lists({ subscription: of.sub }));
  });

  it.each(['subscription', 'invoices'] as const)(
    'Stripe does not answer about the %s: not 2xx, the clock runs, and delivered again it stops',
    async (which) => {
      const { tenantId, owed, since, sub } = await overdue();
      says(sub, 'active');
      const event = pay(owed, -30);
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const asked = reads();
      (which === 'subscription' ? asked.retrieve : asked.invoices).mockRejectedValue(
        new Error('Request aborted due to timeout being reached (10000ms)'),
      );
      for (const _ of [1, 2]) {
        expect(await rig.post(event)).toBeGreaterThanOrEqual(500);
        expect(await clockOf(tenantId)).toEqual(since);
      }
      vi.restoreAllMocks();
      expect(await rig.post(event)).toBe(200);
      expect(await clockOf(tenantId)).toBeNull();
    },
  );

  it('another payment fails while Stripe is asked: the answer is not used, and the clock runs', async () => {
    const { tenantId, owed, sub, ...of } = await overdue();
    says(sub, 'active');
    const event = pay(owed, -30);
    const { list } = rig.stripe.invoices;
    let failed = '';
    vi.spyOn(rig.stripe.invoices, 'list').mockImplementation(((
      ...args: Parameters<typeof list>
    ) => {
      const answer = Reflect.apply(list, rig.stripe.invoices, args);
      if (failed || args[0]?.status !== 'open') return answer;
      failed = 'being made';
      return answer.then(async (page: unknown) => {
        // The clock is saved anew by a failure whose invoice this answer does not have yet.
        failed = await invoice({ tenantId, sub, ...of });
        expect(await rig.post(eventOf(failed, 'payment_failed', -10))).toBe(200);
        return page;
      });
    }) as unknown as typeof list);
    expect(await rig.post(event)).toBe(200);
    expect(failed).toMatch(/^in_/);
    expect(await clockOf(tenantId)).not.toBeNull();
  });
});
