/** The branch of Stripe's webhook for advertising invoices (Q41.513), through the whole app. */

import { platformApi } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildEvent } from '../../../../../tools/stripe-mock/server.mjs';
import { resetRegistryCaches } from '../../../../db/src/registry.ts';
import { type FundsAlarm, setFundsAlarm } from '../../../src/advertising/funds/alarm.ts';
import { chargeOf } from '../../../src/advertising/funds/charges.ts';
import { fundsOn } from '../../../src/advertising/funds/deps.ts';
import { onFundsEvent } from '../../../src/advertising/funds/events.ts';
import { ensureInvoice, payInvoice } from '../../../src/advertising/funds/invoice.ts';
import { runFunds } from '../../../src/advertising/funds/job.ts';
import { onBillingEvent } from '../../../src/billing/events.ts';
import { recorded, subscriptionsOf } from '../../billing/support.ts';
import {
  claimedCharge,
  type FundsRig,
  type FundsTenantOptions,
  fund,
  fundsRig,
  jobContext,
  ledgerRows,
  START,
  setCustomer,
  switchOff,
  withCall,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.useRealTimers();
  await closeConnections();
  vi.resetModules();
});

/** The real driver, whose reads of the list of databases can be made to fail. */
const databasesList = vi.hoisted(() => ({ isLost: false, refused: 0 }));
vi.mock('postgres', async (importOriginal) => {
  const actual = await importOriginal<{ default: object }>();
  type Fn = (...args: unknown[]) => unknown;
  const real = actual.default as Fn;
  const wrapped = (...args: unknown[]): unknown => {
    const sql = real(...args) as { unsafe: Fn; reserve: Fn };
    const losing =
      (unsafe: Fn): Fn =>
      (...query) => {
        if (databasesList.isLost && String(query[0]).includes('platform_api.databases_list')) {
          databasesList.refused += 1;
          return Promise.reject(new Error('the list cannot be read'));
        }
        return unsafe(...query);
      };
    sql.unsafe = losing(sql.unsafe);
    // A statement with a limit goes on a connection of its own.
    const reserve = sql.reserve;
    sql.reserve = () => {
      const lease = reserve() as Promise<{ unsafe: Fn }> & { cancel(): Promise<void> };
      const own = lease.then((conn) => Object.assign(conn, { unsafe: losing(conn.unsafe) }));
      return Object.assign(own, { cancel: () => lease.cancel() });
    };
    return sql;
  };
  return { ...actual, default: Object.assign(wrapped, actual.default) };
});

let rig: FundsRig;
const alarms: FundsAlarm[] = [];
beforeAll(async () => {
  rig = await fundsRig({ webhooks: true });
});
beforeEach(() => {
  alarms.length = 0;
  setFundsAlarm((alarm) => {
    alarms.push(alarm);
  });
});
afterEach(async () => {
  rig.appDeps.stripe = rig.stripe;
  await mode('drop');
  await rig.control('/mock/events/release');
  await mode('deliver');
  await rig.setClock(START);
});
afterAll(async () => {
  setFundsAlarm(null);
  await rig.close();
});

const MEDIA = 100_000;
const FEE = 15_000;
const TAX = 28_750;

type Mode = 'deliver' | 'hold' | 'drop' | 'repeat' | 'reorder';
const mode = (to: Mode) => rig.control('/mock/events', { mode: to });
/** The status of every delivery since `from`, with the type of the event. */
const deliveries = (from: number) =>
  rig.mock.state.events.slice(from).map(({ type, status }) => [type, status]);
const sent = () => rig.mock.state.events.length;
const heldEvents = async (): Promise<Stripe.Event[]> =>
  (await fetch(`${rig.mock.url}/mock/events/held`)).json() as Promise<Stripe.Event[]>;

/** A tenant with a claimed first charge of 1,000.00 and its open invoice. */
async function invoiced(options?: FundsTenantOptions) {
  const tenant = await rig.tenant(options);
  await fund(tenant.db, { renew: true, agreedBudgetMinor: MEDIA, wantedMinor: MEDIA });
  const charge = await claimedCharge(tenant, rig.now());
  const { id } = (await ensureInvoice(tenant.db, charge, rig.deps())) as Stripe.Invoice;
  const stateOf = async () => (await tenant.db.read((tx) => chargeOf(tx, charge.id))).state;
  const received = ['received', `paid:${id}`, MEDIA, FEE, TAX, charge.id];
  return { tenant, db: tenant.db, charge, id, stateOf, received };
}
const payOnPage = (id: string) => rig.control(`/mock/invoices/${id}/pay`);
const syncedAt = async ({ db, charge }: Awaited<ReturnType<typeof invoiced>>) =>
  (await db.read((tx) => chargeOf(tx, charge.id))).syncedAt;

/** What the platform keeps of the subscription: dunning, stage, workspace, the row itself. */
async function subscriptionState(tenantId: string) {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return {
    pastDueSince: runtime?.pastDueSince,
    status: runtime?.status,
    stage: (await platformApi().billing_stage(tenantId)).stage,
    row: await subscriptionsOf(tenantId),
  };
}

/** A tenant whose subscription has a paid invoice, and the payment intent that paid it. */
async function subscribed() {
  const tenant = await rig.tenant({ card: 'subscription' });
  const [row] = await subscriptionsOf(tenant.tenantId);
  const subscription = row?.stripe_subscription_id as string;
  const { data } = await rig.stripe.invoices.list({ customer: tenant.customer });
  const invoice = data[0] as Stripe.Invoice;
  // The stand-in keeps no payment for the invoices of a subscription; Stripe does.
  const intent = `pi_of_${invoice.id}`;
  rig.mock.state.invoicePayments.set(`inpay_${invoice.id}`, {
    id: `inpay_${invoice.id}`,
    object: 'invoice_payment',
    amount_paid: invoice.total,
    created: invoice.created,
    invoice: invoice.id,
    payment: { type: 'payment_intent', payment_intent: intent },
    status: 'paid',
  });
  return { tenant, subscription, invoice, intent };
}

describe('funds events: end to end', () => {
  it('a charge is invoiced, paid with the saved card, announced and stands in the ledger', async () => {
    const { db, charge, stateOf, received } = await invoiced();
    const from = sent();
    expect(await payInvoice(db, charge, rig.deps())).toEqual({ paid: true });
    // Nobody called `syncInvoice`: the signed webhook did.
    expect(deliveries(from)).toEqual([['invoice.paid', 200]]);
    expect(await ledgerRows(db)).toEqual([received]);
    expect(await stateOf()).toBe('paid');
    expect(alarms).toEqual([]);
    // Its id is not kept: a crash could else lose it.
    expect(await recorded(rig.mock.state.events[from]?.id as string)).toBe(false);
  });

  it('a payment whose signature is wrong changes nothing', async () => {
    const { db, id } = await invoiced();
    await mode('hold');
    await payOnPage(id);
    const [event] = await heldEvents();
    rig.appDeps.webhookSecret = 'whsec_another';
    try {
      expect(await rig.deliver(event)).toBe(400);
    } finally {
      rig.appDeps.webhookSecret = rig.mock.secret;
    }
    expect(await ledgerRows(db)).toEqual([]);
  });
});

/** What makes each of the twelve events, given a paid invoice. */
const refundAnd = (act?: string) => async (id: string) => {
  const { id: refund } = await rig.control<Stripe.Refund>(`/mock/invoices/${id}/refund`);
  if (act) await rig.control(`/mock/refunds/${refund}/${act}`);
};
const disputeAnd = (act?: string) => async (id: string) => {
  const { id: dispute } = await rig.control<Stripe.Dispute>(`/mock/invoices/${id}/dispute`);
  if (act) await rig.control(`/mock/disputes/${dispute}/${act}`);
};
/** The event, what makes it, and the kind of loss that stands in the ledger after it. */
const AFTER_PAYMENT: [string, (id: string) => Promise<unknown>, 'refunded' | 'disputed' | null][] =
  [
    ['credit_note.created', (id) => rig.control(`/mock/invoices/${id}/credit-note`), 'refunded'],
    ['refund.created', refundAnd(), 'refunded'],
    ['refund.updated', refundAnd('fail'), null],
    ['refund.failed', refundAnd('fail'), null],
    ['charge.dispute.created', disputeAnd(), 'disputed'],
    ['charge.dispute.funds_withdrawn', disputeAnd(), 'disputed'],
    ['charge.dispute.funds_reinstated', disputeAnd('win'), null],
    ['charge.dispute.closed', disputeAnd('lose'), 'disputed'],
  ];
/** The row of a loss of all that was paid, whoever it names. */
const lossOf = (kind: 'refunded' | 'disputed', chargeId: string) => [
  kind,
  expect.stringMatching(kind === 'refunded' ? /^refund:re_\w+:1$/ : /^dispute:du_\w+:1$/),
  -MEDIA,
  -FEE,
  -TAX,
  chargeId,
];

/** The event of this type among those held back. */
async function heldOf(type: string): Promise<Stripe.Event> {
  const event = (await heldEvents()).find((one) => one.type === type);
  if (!event) throw new Error(`no ${type} was made`);
  return event;
}

describe('funds events: repeated, late, reordered, dropped', () => {
  it.each(AFTER_PAYMENT)(
    '%s: alone it books the payment that was missed, repeated and late nothing more',
    async (type, make, loss) => {
      const paid = await invoiced();
      const rows = [paid.received, ...(loss ? [lossOf(loss, paid.charge.id)] : [])];
      await mode('hold');
      await payOnPage(paid.id);
      await make(paid.id);
      const event = await heldOf(type);
      // `invoice.paid` was lost: this event alone brings the ledger up to date.
      expect(await rig.deliver(event)).toBe(200);
      expect(await ledgerRows(paid.db)).toEqual(rows);
      expect(await rig.deliver(event)).toBe(200);
      await rig.advance(40 * 86_400);
      expect(await rig.deliver(event)).toBe(200);
      expect(await syncedAt(paid)).toEqual(rig.now());
      expect(await ledgerRows(paid.db)).toEqual(rows);
      expect(alarms.map(({ code }) => code)).toEqual(loss === 'disputed' ? ['dispute'] : []);
      expect(await recorded(event.id)).toBe(false);
    },
  );

  it.each([
    ['invoice.payment_failed', { fail: 'card_declined' }],
    ['invoice.payment_action_required', { confirm: true }],
  ])(
    '%s: nothing is booked and nobody alarmed; it may come after the payment',
    async (type, next) => {
      const failed = await invoiced();
      const { tenant, db, charge, id } = failed;
      await mode('hold');
      await rig.control(`/mock/customers/${tenant.customer}/next-payment`, next);
      await expect(payInvoice(db, charge, rig.deps())).rejects.toThrow();
      const event = await heldOf(type);
      expect(await rig.deliver(event)).toBe(200);
      expect(await rig.deliver(event)).toBe(200);
      expect(await syncedAt(failed)).toEqual(START);
      expect(await ledgerRows(db)).toEqual([]);
      expect(await failed.stateOf()).toBe('open');

      // Paid since, and the old event overtakes the new one: the payment is booked by it.
      await payOnPage(id);
      expect(await rig.deliver(event)).toBe(200);
      expect(await ledgerRows(db)).toEqual([failed.received]);
      expect(await rig.deliver(await heldOf('invoice.paid'))).toBe(200);
      expect(await ledgerRows(db)).toEqual([failed.received]);
      expect(alarms).toEqual([]);
    },
  );

  it('invoice.voided: the row is void, also when it is told twice', async () => {
    const { db, id, stateOf } = await invoiced();
    await mode('repeat');
    const from = sent();
    await rig.stripe.invoices.voidInvoice(id);
    expect(deliveries(from)).toEqual([
      ['invoice.voided', 200],
      ['invoice.voided', 200],
    ]);
    expect(await stateOf()).toBe('void');
    expect(await ledgerRows(db)).toEqual([]);
    expect(alarms).toEqual([]);
  });

  it('invoice.paid: twice at once, repeated, and after the events that followed it', async () => {
    const { db, id, charge, received } = await invoiced();
    await mode('hold');
    await payOnPage(id);
    await rig.control(`/mock/invoices/${id}/dispute`);
    const paid = await heldOf('invoice.paid');
    expect(await Promise.all([rig.deliver(paid), rig.deliver(paid)])).toEqual([200, 200]);
    const from = sent();
    await rig.control('/mock/events/release', { order: 'reversed' });
    expect(deliveries(from)).toEqual([
      ['charge.dispute.funds_withdrawn', 200],
      ['charge.dispute.created', 200],
      ['invoice.paid', 200],
    ]);
    expect(await ledgerRows(db)).toEqual([received, lossOf('disputed', charge.id)]);
  });
});

describe('funds events: not ours', () => {
  it('an invoice of a subscription: the old path runs, once per event', async () => {
    const { tenant, subscription } = await subscribed();
    const from = sent();
    await rig.control(`/mock/subscriptions/${subscription}/invoice`, { outcome: 'failed' });
    const failed = rig.mock.state.events
      .slice(from)
      .find((e) => e.type === 'invoice.payment_failed');
    expect(failed?.status).toBe(200);
    expect(await recorded(failed?.id as string)).toBe(true);
    expect((await subscriptionState(tenant.tenantId)).pastDueSince).toEqual(rig.now());
    // The clock ends when what is owed is paid; the payment of a later invoice does not end it.
    const [owed] = (await rig.stripe.invoices.list({ subscription, status: 'open' })).data;
    await rig.control(`/mock/invoices/${owed?.id}/pay`);
    expect((await subscriptionState(tenant.tenantId)).pastDueSince).toBeNull();
    expect(await ledgerRows(tenant.db)).toEqual([]);
    expect(alarms).toEqual([]);
  });

  it.each([
    'invoice.paid',
    'invoice.payment_failed',
    'invoice.payment_action_required',
    'invoice.voided',
    'invoice.marked_uncollectible',
  ])('%s of a subscription: the branch asks Stripe nothing', async (type) => {
    const { invoice } = await subscribed();
    const stripe = new Proxy(rig.stripe, {
      get(_client, name) {
        throw new Error(`Stripe was called: ${String(name)}`);
      },
    });
    const event = buildEvent(type, invoice) as Stripe.Event;
    expect(await onFundsEvent(event, { ...rig.deps(), stripe })).toBeNull();
  });

  it.each([
    'invoice.paid',
    'invoice.payment_failed',
    'invoice.payment_action_required',
    'invoice.voided',
    'invoice.marked_uncollectible',
    'credit_note.created',
    'charge.refunded',
    'refund.created',
    'refund.updated',
    'refund.failed',
    'charge.dispute.created',
    'charge.dispute.funds_withdrawn',
    'charge.dispute.funds_reinstated',
    'charge.dispute.closed',
    'checkout.session.completed',
    'customer.subscription.updated',
  ])('%s of a subscription: null, and no row in the ledger', async (type) => {
    const { tenant, invoice, intent } = await subscribed();
    const object = type.startsWith('invoice.')
      ? invoice
      : { id: 'object_1', invoice: invoice.id, payment_intent: intent, metadata: {} };
    const event = buildEvent(type, object) as Stripe.Event;
    expect(await onFundsEvent(event, rig.deps())).toBeNull();
    expect(await ledgerRows(tenant.db)).toEqual([]);
    expect(alarms).toEqual([]);
  });

  it.each([
    ['refund.created', true],
    ['charge.refunded', true],
    ['charge.dispute.funds_withdrawn', true],
    // The billing of the platform has no use for this one, whoever paid.
    ['charge.dispute.created', false],
  ])('%s of a subscription goes on to the old path (kept there: %s)', async (type, isKept) => {
    const { tenant, intent } = await subscribed();
    const event = buildEvent(type, { id: 'object_1', payment_intent: intent }) as Stripe.Event;
    expect(await onBillingEvent(event, rig.deps())).toBe(isKept);
    expect(await rig.deliver(event)).toBe(200);
    expect(await recorded(event.id)).toBe(isKept);
    expect(await ledgerRows(tenant.db)).toEqual([]);
  });

  it('whose a refund is may not be guessed: without an answer it fails, and is sent again', async () => {
    const { intent } = await subscribed();
    const unanswered = withCall(rig.stripe, 'invoicePayments.list', () => {
      throw new Error('Stripe does not answer');
    });
    const object = { id: 'object_1', payment_intent: intent };
    for (const type of ['refund.created', 'charge.dispute.funds_withdrawn']) {
      const event = buildEvent(type, object) as Stripe.Event;
      rig.appDeps.stripe = unanswered;
      expect(await rig.deliver(event), type).toBe(500);
      expect(await recorded(event.id)).toBe(false);
      rig.appDeps.stripe = rig.stripe;
      expect(await rig.deliver(event), type).toBe(200);
      expect(await recorded(event.id)).toBe(true);
    }
    // Its `refund.*` comes beside this one, and tells us the same.
    const event = buildEvent('charge.refunded', object) as Stripe.Event;
    expect(await onFundsEvent(event, { ...rig.deps(), stripe: unanswered })).toBeNull();
  });

  it('Stripe that never answers holds the look for 5 seconds', async () => {
    const stripe = withCall(rig.stripe, 'invoices.retrieve', () => new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const event = buildEvent('credit_note.created', { id: 'cn_1', invoice: 'in_1' });
      const told = onFundsEvent(event as Stripe.Event, { ...rig.deps(), stripe }).catch(
        (error: Error) => error.message,
      );
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await told).toContain('did not say in time');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a refund, a dispute and a credit note that lead to no invoice', async () => {
    for (const [type, object] of [
      ['refund.created', { id: 're_1', payment_intent: null }],
      ['charge.dispute.created', { id: 'du_1', payment_intent: 'pi_without_invoice' }],
      ['credit_note.created', { id: 'cn_1', invoice: 'in_gone' }],
    ] as const) {
      const event = buildEvent(type, object) as Stripe.Event;
      expect(await onFundsEvent(event, rig.deps())).toBeNull();
    }
  });
});

describe('funds events: a tenant another region serves', () => {
  // Stripe has one address for every region. Here the deployment is North America's and the tenant the
  // EU's, so that no second database is needed.
  afterEach(() => {
    databasesList.isLost = false;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  const DROPPED = 'advertising.funds.event_dropped';
  const elsewhere = () => {
    vi.stubEnv('APP_REGION', 'na');
    return vi.spyOn(console, 'warn').mockImplementation(() => {});
  };

  it('is dropped unread and answered 200, and each has its line; the job of its own region books it', async () => {
    const { db, id, charge, stateOf, received } = await invoiced();
    await mode('hold');
    await payOnPage(id);
    await rig.control(`/mock/invoices/${id}/refund`);
    const [paid, refunded] = [await heldOf('invoice.paid'), await heldOf('refund.created')];
    const warn = elsewhere();
    expect(await rig.deliver(paid)).toBe(200);
    expect(warn.mock.calls.flat().filter((line) => /^region\.misrouted /.test(line))).toHaveLength(
      1,
    );
    // Within the same minute, in which `region.misrouted` is silent.
    expect(await rig.deliver(refunded)).toBe(200);
    expect(warn.mock.calls.filter(([line]) => line === DROPPED)).toEqual([
      [DROPPED, { invoiceId: id, eventType: 'invoice.paid' }],
      [DROPPED, { invoiceId: id, eventType: 'refund.created' }],
    ]);
    vi.unstubAllEnvs();
    expect(await ledgerRows(db)).toEqual([]);
    expect(await stateOf()).toBe('open');
    expect(alarms).toEqual([]);
    // Stripe sends neither again: the job of the region that serves the tenant reads the invoice.
    await runFunds(jobContext(db), rig.deps());
    expect(await ledgerRows(db)).toEqual([received, lossOf('refunded', charge.id)]);
    expect(await stateOf()).toBe('paid');
  });

  it('a list of databases that cannot be read is no refusal: 500, and sent again', async () => {
    const { db, id } = await invoiced();
    await mode('hold');
    await payOnPage(id);
    const event = await heldOf('invoice.paid');
    const warn = elsewhere();
    resetRegistryCaches();
    databasesList.refused = 0;
    databasesList.isLost = true;
    expect(await rig.deliver(event)).toBe(500);
    // The list was asked for, and it is what failed.
    expect(databasesList.refused).toBeGreaterThan(0);
    expect(warn.mock.calls.filter(([line]) => line === DROPPED)).toEqual([]);
    // With the list back the same event meets the region's refusal.
    databasesList.isLost = false;
    expect(await rig.deliver(event)).toBe(200);
    expect(warn.mock.calls.filter(([line]) => line === DROPPED)).toHaveLength(1);
    vi.unstubAllEnvs();
    expect(await ledgerRows(db)).toEqual([]);
  });

  it('an invoice of a customer of nobody that names it: staff are told, and it is not opened', async () => {
    const { tenant, id } = await invoiced();
    await mode('hold');
    await payOnPage(id);
    const event = await heldOf('invoice.paid');
    await setCustomer(tenant.tenantId, null);
    elsewhere();
    expect(await rig.deliver(event)).toBe(200);
    expect(alarms).toEqual([{ code: 'invoice_mismatch', tenantId: null, invoiceId: id }]);
  });
});

describe('funds events: a failure is sent again', () => {
  it('the first read fails: 500, nothing recorded; the second delivery books', async () => {
    const { db, id, stateOf, received } = await invoiced();
    let reads = 0;
    rig.appDeps.stripe = withCall(rig.stripe, 'invoices.retrieve', async (call, args) => {
      reads += 1;
      if (reads === 1) throw new Error('Stripe does not answer');
      return call(...args);
    });
    const from = sent();
    await payOnPage(id);
    expect(deliveries(from)).toEqual([['invoice.paid', 500]]);
    const first = rig.mock.state.events[from]?.id as string;
    expect(await recorded(first)).toBe(false);
    expect(await ledgerRows(db)).toEqual([]);
    expect(await stateOf()).toBe('open');

    const invoice = rig.mock.state.invoices.get(id);
    expect(await rig.deliver({ ...buildEvent('invoice.paid', invoice), id: first })).toBe(200);
    expect(await ledgerRows(db)).toEqual([received]);
    expect(await stateOf()).toBe('paid');
  });

  it('a refund whose payment cannot be looked up is not taken for a foreign one', async () => {
    const { db, id, charge, received } = await invoiced();
    await mode('hold');
    await payOnPage(id);
    await rig.control(`/mock/invoices/${id}/refund`);
    const event = await heldOf('refund.created');
    rig.appDeps.stripe = withCall(rig.stripe, 'invoicePayments.list', () => {
      throw new Error('Stripe does not answer');
    });
    expect(await rig.deliver(event)).toBe(500);
    rig.appDeps.stripe = rig.stripe;
    expect(await rig.deliver(event)).toBe(200);
    expect(await ledgerRows(db)).toEqual([received, lossOf('refunded', charge.id)]);
  });
});

describe('funds events: key off', () => {
  it('a payment is booked all the same', async () => {
    const { tenant, db, id, stateOf, received } = await invoiced();
    await switchOff(tenant);
    expect(await fundsOn(tenant.tenantId)).toBe(false);
    await payOnPage(id);
    expect(await ledgerRows(db)).toEqual([received]);
    expect(await stateOf()).toBe('paid');
  });
});

describe('funds events: the subscription stays untouched', () => {
  it('a failed advertising invoice leaves dunning, the stage and the workspace as they were', async () => {
    const { tenant, db, charge, stateOf } = await invoiced({ card: 'subscription' });
    const before = await subscriptionState(tenant.tenantId);
    expect(before).toMatchObject({ pastDueSince: null, status: 'active', stage: 'ok' });
    expect(before.row).toHaveLength(1);
    const from = sent();
    await rig.control(`/mock/customers/${tenant.customer}/next-payment`, { fail: 'card_declined' });
    await expect(payInvoice(db, charge, rig.deps())).rejects.toThrow();
    expect(deliveries(from)).toEqual([['invoice.payment_failed', 200]]);
    expect(await subscriptionState(tenant.tenantId)).toEqual(before);
    expect(await stateOf()).toBe('open');
  });

  it('a paid advertising invoice does not end the dunning of the subscription', async () => {
    const { tenant, id, stateOf } = await invoiced({ card: 'subscription' });
    const [row] = await subscriptionsOf(tenant.tenantId);
    const route = `/mock/subscriptions/${row?.stripe_subscription_id}/invoice`;
    await rig.control(route, { outcome: 'failed' });
    const before = await subscriptionState(tenant.tenantId);
    expect(before.pastDueSince).toEqual(rig.now());
    await payOnPage(id);
    expect(await stateOf()).toBe('paid');
    expect(await subscriptionState(tenant.tenantId)).toEqual(before);
  });

  it.each(['paid', 'open', 'void', 'uncollectible'] as const)(
    'an advertising invoice that is %s neither starts, keeps nor ends the clock of the subscription',
    async (state) => {
      const { tenant, id } = await invoiced({ card: 'subscription' });
      const [row] = await subscriptionsOf(tenant.tenantId);
      const subscription = String(row?.stripe_subscription_id);
      const { tenantId } = tenant;
      const clock = async () => (await subscriptionState(tenantId)).pastDueSince;
      const calm = await subscriptionState(tenantId);
      const held = () => rig.mock.state.invoices.get(id) as Stripe.Invoice;
      const make = async () => {
        if (state === 'paid') await payOnPage(id);
        if (state === 'open') {
          await rig.control(`/mock/customers/${tenant.customer}/next-payment`, {
            fail: 'card_declined',
          });
          await expect(rig.stripe.invoices.pay(id)).rejects.toThrow();
        }
        if (state === 'void') await rig.stripe.invoices.voidInvoice(id);
        if (state === 'uncollectible') {
          // As Stripe writes it off by itself, which is a debt of a subscription.
          const written = { ...held(), status: 'uncollectible' } as Stripe.Invoice;
          rig.mock.state.invoices.set(id, written);
          const event = buildEvent('invoice.marked_uncollectible', written) as Stripe.Event;
          expect(await rig.deliver(event)).toBe(200);
          expect(await recorded(event.id)).toBe(false);
        }
        expect((await rig.stripe.invoices.retrieve(id)).status).toBe(state);
      };
      await make();
      expect(await subscriptionState(tenantId)).toEqual(calm);

      // The clock runs for the subscription, and the same news of the advertising leaves it.
      await rig.control(`/mock/subscriptions/${subscription}/invoice`, { outcome: 'failed' });
      const since = await clock();
      expect(since).toEqual(rig.now());
      const invoice = held();
      for (const type of [
        'invoice.paid',
        'invoice.payment_failed',
        'invoice.voided',
        'invoice.marked_uncollectible',
      ]) {
        expect(await rig.deliver(buildEvent(type, invoice) as Stripe.Event), type).toBe(200);
      }
      expect(await clock()).toEqual(since);

      // Its own debt is paid: the clock ends, whatever the advertising invoice is.
      const [owed] = (await rig.stripe.invoices.list({ subscription, status: 'open' })).data;
      await rig.control(`/mock/invoices/${owed?.id}/pay`);
      expect(await clock()).toBeNull();
      const { row: rows, ...rest } = await subscriptionState(tenantId);
      expect(rest).toMatchObject({ status: 'active', stage: 'ok' });
      expect(rows).toHaveLength(1);
    },
  );

  it('two runs of one event of the subscription: the second is told 409, one of ours never', async () => {
    const { invoice } = await subscribed();
    const event = buildEvent('invoice.paid', invoice) as Stripe.Event;
    expect(
      await platformApi().billing_event_begin(event.id, '01980000-0000-7000-8000-000000000001'),
    ).toBe('run');
    expect(await rig.deliver(event)).toBe(409);
    expect(await recorded(event.id)).toBe(false);

    const { db, id, received } = await invoiced();
    await mode('hold');
    await payOnPage(id);
    const paid = await heldOf('invoice.paid');
    expect(
      await platformApi().billing_event_begin(paid.id, '01980000-0000-7000-8000-000000000001'),
    ).toBe('run');
    expect(await rig.deliver(paid)).toBe(200);
    expect(await ledgerRows(db)).toEqual([received]);

    // The other runs never end here: left open, they are the alert `billing_event_open` an hour later.
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.billing_event_claims where event_id = any($1::text[])', [
        [event.id, paid.id],
      ]),
    );
  });
});
