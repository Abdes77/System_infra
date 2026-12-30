// Revenue from the webhook (step TAB2S05c): the rows of `platform.revenue_entries` that the events
// of Stripe leave, however often and in whatever order they come, and what the webhook still does
// when the figures fail. The amounts are judged by the money stories (revenue-stories).
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type PlatformApi, PlatformApiError, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { resetReportThrottle } from '@erp/jobs/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingEventBusy } from '../../src/billing/events.ts';
import {
  type BillingDeps,
  createStripeClient,
  HANDLED_EVENTS,
  onBillingEvent,
  putChargeRefunds,
  putInvoiceRevenue,
  REVENUE_EVENTS,
  revenueOfEvent,
  subscriptionOfInvoice,
} from '../../src/billing/index.ts';
import { MONEY_STORIES } from './revenue-stories/invoices.ts';
import type { MoneyStory } from './revenue-stories/shapes.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  ensureStandardPlan,
  type PaidTenant,
  paidTenant,
  recorded,
} from './support.ts';

/** Part of every planted id: the rows outlive a run. */
const RUN = newId().replaceAll('-', '').slice(-10);
let count = 0;
const sid = (kind: string) => `${kind}_${RUN}n${++count}`;

let rig: BillingRig;
/** One company for every case that does not change it. */
let company: PaidTenant;

beforeAll(async () => {
  await ensureStandardPlan();
  rig = await billingRig();
  company = await paidTenant(rig);
});
afterAll(async () => {
  await rig?.close();
});
beforeEach(() => resetReportThrottle());

/** A control route of the stand-in. */
async function control<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${rig.mock.url}${path}`, { method: 'POST', body: JSON.stringify(body) });
  const answer = await res.json();
  if (!res.ok) throw new Error(`${path}: ${JSON.stringify(answer)}`);
  return answer as T;
}
const plant = (objects: Record<string, unknown>) => control('/mock/objects', objects);

const deps = () => ({ stripe: rig.stripe, platform: platformApi() });

/** The stored rows of these invoices, refunds and disputes, by key. */
async function stored(...sourceIds: string[]) {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select source, source_id, line, tenant_id::text, user_id::text, amount_minor::int8 as amount,
              currency, paid_at, period_from, period_to
         from platform.revenue_entries where source_id = any($1::text[])
        order by source, source_id, line`,
      [sourceIds],
    ),
  );
  const iso = (v: unknown) => new Date(v as string).toISOString();
  return rows.map((r) => ({
    source: r.source as string,
    sourceId: r.source_id as string,
    line: r.line as string,
    tenantId: r.tenant_id as string | null,
    userId: r.user_id as string | null,
    amountMinor: Number(r.amount),
    currency: r.currency as string,
    paidAt: iso(r.paid_at),
    periodFrom: iso(r.period_from),
    periodTo: iso(r.period_to),
  }));
}
/** The sums by source. */
async function sums(...sourceIds: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const r of await stored(...sourceIds)) {
    out[r.source] = (out[r.source] ?? 0) + r.amountMinor;
  }
  return out;
}

/** A paid renewal whose event nobody received; the event is handed back. */
async function quietRenewal(subscription = company.subscriptionId) {
  const invoice = (await rig.hold(() => rig.mock.renew(subscription, 'paid'))) as Stripe.Invoice;
  return {
    id: invoice.id,
    amount: invoice.amount_paid,
    event: buildEvent('invoice.paid', invoice),
  };
}
const refundOf = (invoice: string, input: Record<string, unknown> = {}) =>
  control<Stripe.Refund>('/mock/refunds', { invoice, notify: false, ...input });
const moveRefund = (id: string, status: string) =>
  control<Stripe.Refund>(`/mock/refunds/${id}`, { status, notify: false });
const disputeOf = (invoice: string, outcome: string) =>
  control<Stripe.Dispute>('/mock/disputes', { invoice, outcome, notify: false });
/** An event of the object as Stripe has it now. */
const chargeEvent = (refund: Stripe.Refund) =>
  buildEvent('charge.refunded', rig.mock.state.charges.get(refund.charge as string));

async function deliver(...events: Stripe.Event[]) {
  for (const event of events) expect((await rig.post(event)).status).toBe(200);
}

const pastDueOf = async (tenantId: string) =>
  (await platformApi().tenant_runtime(tenantId))?.pastDueSince ?? null;

/**
 * A company whose clock runs, although nothing is owed any more: its failed invoice was paid and that
 * event did not arrive. (An open invoice would keep the clock running after the next renewal.)
 */
async function owingTenant() {
  const paying = await paidTenant(rig);
  const failed = (await rig.mock.renew(paying.subscriptionId, 'failed')) as Stripe.Invoice;
  expect(await pastDueOf(paying.tenantId)).not.toBeNull();
  await rig.hold(() => rig.mock.payInvoice(failed.id));
  return paying;
}

/** The calls to Stripe made while `work` runs. */
async function callsDuring(work: () => Promise<unknown>): Promise<string[]> {
  const calls: string[] = [];
  const note = (r: Stripe.RequestEvent) => calls.push(`${r.method} ${r.path.split('?')[0]}`);
  rig.stripe.on('request', note);
  try {
    await work();
  } finally {
    rig.stripe.off('request', note);
  }
  return calls;
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length < 2) return [[...items]];
  return items.flatMap((item, i) =>
    permutations(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]),
  );
}

describe('the order of storing and marking', () => {
  it('revenue is stored before the event is recorded as done', async () => {
    const renewal = await quietRenewal();
    const real = platformApi();
    const seen: string[] = [];
    const platform: PlatformApi = {
      ...real,
      async revenue_put(rows) {
        seen.push('revenue_put');
        return real.revenue_put(rows);
      },
      async billing_event_begin(id, token) {
        seen.push('billing_event_begin');
        return real.billing_event_begin(id, token);
      },
      // A paid invoice ends its claim and leaves its note in this one step.
      async billing_event_done(id, token, about) {
        seen.push(`billing_event_done with ${(await stored(renewal.id)).length} row`);
        return real.billing_event_done(id, token, about);
      },
    };
    expect(await onBillingEvent(renewal.event, { ...deps(), platform })).toBe(true);
    expect(seen).toEqual(['billing_event_begin', 'revenue_put', 'billing_event_done with 1 row']);
    expect(await stored(renewal.id)).toMatchObject([
      {
        source: 'invoice',
        tenantId: company.tenantId,
        userId: company.ownerId,
        amountMinor: renewal.amount,
        currency: 'EUR',
      },
    ]);
  });

  it('a killed process loses nothing: the event comes again, the rows stay, its work is done once', async () => {
    const paying = await owingTenant();
    const renewal = await quietRenewal(paying.subscriptionId);
    const real = platformApi();
    const killed: PlatformApi = {
      ...real,
      billing_clock_save: () => Promise.reject(new Error('killed')),
      // A killed process frees nothing: the event stays taken until its 300 seconds are over.
      billing_event_release: () => Promise.reject(new Error('killed')),
    };
    await expect(onBillingEvent(renewal.event, { ...deps(), platform: killed })).rejects.toThrow(
      'killed',
    );
    const rows = await stored(renewal.id);
    expect(rows).toHaveLength(1);
    expect(await recorded(renewal.event.id)).toBe(false);
    expect(await pastDueOf(paying.tenantId)).not.toBeNull();

    await expect(onBillingEvent(renewal.event, deps())).rejects.toThrow(BillingEventBusy);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.billing_event_claims set claimed_at = claimed_at - interval '301 seconds'
          where event_id = $1`,
        [renewal.event.id],
      ),
    );
    const work = vi.fn(real.billing_clock_save);
    const again = { ...deps(), platform: { ...real, billing_clock_save: work } };
    expect(await onBillingEvent(renewal.event, again)).toBe(true);
    expect(await onBillingEvent(renewal.event, again)).toBe(false);
    expect(work).toHaveBeenCalledTimes(1);
    expect(await pastDueOf(paying.tenantId)).toBeNull();
    expect(await stored(renewal.id)).toEqual(rows);
  });

  // All 24 orders, in four cases by the event that comes first.
  it.each([0, 1, 2, 3])(
    'events repeated and out of order leave the same rows (first: %i)',
    async (first) => {
      const orders = permutations([0, 1, 2, 3]).filter((order) => order[0] === first);
      expect(orders).toHaveLength(6);
      for (const order of orders) {
        const renewal = await quietRenewal();
        const refund = await refundOf(renewal.id, { amount: 700 });
        const lost = await disputeOf(renewal.id, 'withdrawn');
        const won = await disputeOf(renewal.id, 'reinstated');
        const events = [
          renewal.event,
          chargeEvent(refund),
          buildEvent('charge.dispute.funds_withdrawn', lost),
          buildEvent('charge.dispute.funds_reinstated', won),
        ];
        const sent = order.map((i) => events[i] as Stripe.Event);
        await deliver(...sent, ...sent);
        expect(await sums(renewal.id, refund.id, lost.id)).toEqual({
          invoice: 3000,
          refund: -700,
          dispute: -2300,
          dispute_won: 2300,
        });
        for (const event of events) expect(await recorded(event.id)).toBe(true);
      }
    },
  );

  it('a refund before its invoice puts the rows of both', async () => {
    const renewal = await quietRenewal();
    const refund = await refundOf(renewal.id);
    await deliver(chargeEvent(refund));
    const rows = await stored(renewal.id, refund.id);
    expect(rows.map((r) => [r.source, r.amountMinor])).toEqual([
      ['invoice', renewal.amount],
      ['refund', -renewal.amount],
    ]);
    expect(rows[1]).toMatchObject({ tenantId: company.tenantId, userId: company.ownerId });
    await deliver(renewal.event);
    expect(await stored(renewal.id, refund.id)).toEqual(rows);
  });
});

describe('what each event brings', () => {
  it('handles the seven events of revenue; the new ones are marked and answer true once', async () => {
    expect(REVENUE_EVENTS).toHaveLength(7);
    for (const type of REVENUE_EVENTS) expect(HANDLED_EVENTS.has(type)).toBe(true);
    const renewal = await quietRenewal();
    const refund = await refundOf(renewal.id, { amount: 1 });
    const event = buildEvent('refund.updated', refund);
    expect(await onBillingEvent(event, deps())).toBe(true);
    expect(await onBillingEvent(event, deps())).toBe(false);
  });

  it('a refund that succeeded at once is stored by refund.created alone', async () => {
    const renewal = await quietRenewal();
    const refund = await refundOf(renewal.id, { amount: 1200 });
    const event = buildEvent('refund.updated', refund);
    await deliver({ ...event, type: 'refund.created' } as Stripe.Event);
    expect(await sums(renewal.id, refund.id)).toEqual({ invoice: 3000, refund: -1200 });
  });

  it('a refund that is pending, succeeds and then fails, step by step', async () => {
    const renewal = await quietRenewal();
    const { id } = await refundOf(renewal.id, { amount: 1200, status: 'pending' });
    const refund = rig.mock.state.refunds.get(id) as Stripe.Refund;
    expect(await revenueOfEvent(deps(), chargeEvent(refund))).toEqual({
      added: 0,
      skipped: 'not_final',
    });
    expect(await stored(renewal.id, id)).toEqual([]);
    await deliver(buildEvent('refund.updated', await moveRefund(id, 'succeeded')));
    expect(await sums(renewal.id, id)).toEqual({ invoice: 3000, refund: -1200 });
    await deliver(buildEvent('refund.failed', await moveRefund(id, 'failed')));
    expect(await sums(renewal.id, id)).toEqual({
      invoice: 3000,
      refund: -1200,
      refund_failed: 1200,
    });
  });

  it('a refund that was canceled is not waited for; beside one under way it is', async () => {
    const renewal = await quietRenewal();
    const { id } = await refundOf(renewal.id, { amount: 1200, status: 'pending' });
    const canceled = await moveRefund(id, 'canceled');
    expect(await revenueOfEvent(deps(), buildEvent('refund.updated', canceled))).toEqual({
      added: 0,
      skipped: 'canceled',
    });
    const second = await refundOf(renewal.id, { amount: 300, status: 'pending' });
    expect(await revenueOfEvent(deps(), chargeEvent(canceled))).toEqual({
      added: 0,
      skipped: 'not_final',
    });
    expect(await stored(id, second.id)).toEqual([]);
    await deliver(buildEvent('refund.updated', await moveRefund(second.id, 'succeeded')));
    expect(await sums(renewal.id, id, second.id)).toEqual({ invoice: 3000, refund: -300 });
  });

  it.each([0, 1, 2, 3])(
    'a refund that failed, its events in every order (first: %i)',
    async (first) => {
      const orders = permutations([0, 1, 2, 3]).filter((order) => order[0] === first);
      expect(orders).toHaveLength(6);
      for (const order of orders) {
        const renewal = await quietRenewal();
        const pending = await refundOf(renewal.id, { amount: 1200, status: 'pending' });
        const events = [chargeEvent(pending)];
        events.push(buildEvent('refund.updated', await moveRefund(pending.id, 'succeeded')));
        const failed = await moveRefund(pending.id, 'failed');
        events.push(buildEvent('refund.updated', failed), buildEvent('refund.failed', failed));
        await deliver(...order.map((i) => events[i] as Stripe.Event));
        expect(await sums(renewal.id, pending.id)).toEqual({
          invoice: 3000,
          refund: -1200,
          refund_failed: 1200,
        });
      }
    },
  );

  it('a dispute lost, then won', async () => {
    const renewal = await quietRenewal();
    const lost = await disputeOf(renewal.id, 'withdrawn');
    await deliver(buildEvent('charge.dispute.funds_withdrawn', lost));
    expect(await sums(renewal.id, lost.id)).toEqual({ invoice: 3000, dispute: -3000 });
    const won = await disputeOf(renewal.id, 'reinstated');
    await deliver(buildEvent('charge.dispute.funds_reinstated', won));
    expect(await sums(renewal.id, lost.id)).toEqual({
      invoice: 3000,
      dispute: -3000,
      dispute_won: 3000,
    });
  });

  it('a company with a balance that pays a part counts what was paid', async () => {
    const paying = await paidTenant(rig);
    const customer = rig.mock.state.subscriptions.get(paying.subscriptionId).customer as string;
    await rig.stripe.customers.createBalanceTransaction(customer, {
      amount: -1000,
      currency: 'eur',
    });
    const renewal = (await rig.mock.renew(paying.subscriptionId, 'paid')) as Stripe.Invoice;
    expect(renewal).toMatchObject({ total: 3000, amount_paid: 2000 });
    expect(await sums(renewal.id)).toEqual({ invoice: 2000 });
  });

  it('a refund still finds its person when the subscription is gone', async () => {
    const leaving = await paidTenant(rig);
    const renewal = await quietRenewal(leaving.subscriptionId);
    await deliver(renewal.event);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.subscription where reference_id = $1::uuid', [leaving.tenantId]),
    );
    const event = chargeEvent(await refundOf(renewal.id));
    expect(await revenueOfEvent(deps(), event)).toEqual({ added: 1, skipped: null });
    const [refund] = rig.mock.state.refunds.values().toArray().slice(-1) as Stripe.Refund[];
    expect(await stored(refund?.id as string)).toMatchObject([
      { userId: leaving.ownerId, amountMinor: -3000 },
    ]);
  });
});

describe('what gives no row', () => {
  it('the first invoice of a new company comes before the company: the webhook leaves it to the daily reading', async () => {
    const before = rig.mock.state.events.length;
    let fresh: PaidTenant | undefined;
    const calls = await callsDuring(async () => {
      fresh = await paidTenant(rig);
    });
    const sent = rig.mock.state.events.slice(before);
    const paid = sent.find((e: { type: string }) => e.type === 'invoice.paid');
    expect(paid?.status).toBe(200);
    const invoice = paid?.event.data.object.id as string;
    expect(await stored(invoice)).toEqual([]);
    expect(calls.filter((c) => c.includes('invoice'))).toEqual([]);
    // What the daily reading does with the same event, once the company is there.
    expect(await revenueOfEvent(deps(), paid?.event as Stripe.Event)).toEqual({
      added: 1,
      skipped: null,
    });
    expect(await stored(invoice)).toMatchObject([
      { tenantId: fresh?.tenantId, userId: fresh?.ownerId, amountMinor: 3000 },
    ]);
  });

  it('an invoice without a subscription and one of an unknown subscription ask Stripe nothing', async () => {
    const { event } = await quietRenewal();
    const unknown = structuredClone(event);
    const invoice = unknown.data.object as Stripe.Invoice;
    (invoice.parent?.subscription_details as { subscription: string }).subscription = sid('sub');
    const none = buildEvent('invoice.paid', { ...(event.data.object as object), parent: null });
    const old = buildEvent('invoice.paid', { ...invoice, parent: null, subscription: sid('sub') });
    const calls = await callsDuring(async () => {
      expect((await revenueOfEvent(deps(), unknown))?.skipped).toBe('unknown_company');
      expect((await revenueOfEvent(deps(), old))?.skipped).toBe('unknown_company');
      expect((await revenueOfEvent(deps(), none))?.skipped).toBe('no_subscription');
    });
    expect(calls).toEqual([]);
  });

  it('an event of another kind costs no call and is no event of revenue', async () => {
    const subscription = rig.mock.state.subscriptions.get(company.subscriptionId);
    const event = buildEvent('customer.subscription.updated', subscription);
    const calls = await callsDuring(async () => {
      expect(await revenueOfEvent(deps(), event)).toBeNull();
    });
    expect(calls).toEqual([]);
    // The event's own work reads the subscription as it is now, and nothing of revenue is read.
    const work = await callsDuring(async () => {
      expect(await onBillingEvent(event, deps())).toBe(true);
    });
    expect(work).toEqual([`GET /v1/subscriptions/${company.subscriptionId}`]);
  });

  it('what Stripe does not have is skipped and not reported', async () => {
    const report = vi.fn();
    const { event } = await quietRenewal();
    const gone = structuredClone(event);
    (gone.data.object as { id: string }).id = sid('in');
    const events = [
      gone,
      buildEvent('charge.refunded', { id: sid('ch') }),
      buildEvent('refund.failed', { id: sid('re'), charge: sid('ch') }),
      buildEvent('refund.updated', { id: sid('re'), charge: null }),
      buildEvent('charge.dispute.funds_withdrawn', { id: sid('du') }),
    ];
    for (const one of events) {
      expect(await revenueOfEvent(deps(), one)).toEqual({ added: 0, skipped: 'no_invoice' });
      expect(await onBillingEvent(one, { ...deps(), report })).toBe(true);
    }
    expect(report).not.toHaveBeenCalled();
  });

  it('a refund of a charge that paid no subscription, and one of a charge that paid nothing', async () => {
    const charge = (id: string) => ({ id, created: 1_780_000_000, payment_intent: `pi_${id}` });
    const refund = (id: string) => ({
      id: `re_${id}`,
      charge: id,
      amount: 500,
      status: 'succeeded',
    });
    const [ads, alone] = [sid('ch'), sid('ch')];
    const invoice = { ...(await quietRenewal()).event.data.object, id: sid('in'), parent: null };
    await plant({
      invoices: [invoice],
      charges: [charge(ads), charge(alone)],
      refunds: [refund(ads), refund(alone)],
      invoice_payments: [
        paymentOf(invoice.id, { type: 'payment_intent', payment_intent: `pi_${ads}` }),
        // A payment that was tried and given up joins nothing.
        {
          ...paymentOf(invoice.id, { type: 'payment_intent', payment_intent: `pi_${alone}` }),
          status: 'canceled',
        },
      ],
    });
    expect((await putChargeRefunds(deps(), ads)).skipped).toBe('no_subscription');
    expect((await putChargeRefunds(deps(), alone)).skipped).toBe('no_invoice');
  });
});

describe('never in the way', () => {
  /** A company that is past due, and the event of the payment that ends it. */
  async function pastDue() {
    const paying = await owingTenant();
    return { ...paying, renewal: await quietRenewal(paying.subscriptionId) };
  }
  const reporter = () => {
    const messages: string[] = [];
    const report = (error: unknown) => {
      messages.push((error as Error).message);
    };
    return { messages, report };
  };

  type Answer = (req: IncomingMessage, res: ServerResponse) => void;
  const servers: Server[] = [];
  afterAll(() => {
    for (const server of servers) {
      server.closeAllConnections();
      server.close();
    }
  });
  const passOn: Answer = async (req, res) => {
    const answer = await fetch(`${rig.mock.url}${req.url}`, {
      headers: { authorization: req.headers.authorization ?? '' },
    }).catch((error: unknown) => {
      // Nobody waits for it any more, and the stand-in may be closed by now.
      if (res.destroyed) return null;
      throw error;
    });
    if (!answer) return;
    res.writeHead(answer.status, { 'content-type': 'application/json' });
    res.end(await answer.text());
  };
  /** A client whose reads for the figures `answer` serves; the lists of invoices and
   * the subscriptions, which the event's own work asks for, come from the stand-in. */
  async function clientOf(answer: Answer) {
    const server = createServer((req, res) =>
      (/^\/v1\/(invoices\?|subscriptions[/?])/.test(req.url ?? '') ? passOn : answer)(req, res),
    );
    servers.push(server);
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    return createStripeClient({ mockUrl: `http://127.0.0.1:${port}` });
  }

  it('a failure in the figures still ends the past-due state', async () => {
    const closed = await clientOf((req) => req.destroy());
    const real = platformApi();
    const refusing: PlatformApi = {
      ...real,
      revenue_put: () => Promise.reject(new PlatformApiError('INVALID_BATCH')),
    };
    const odd = await pastDue();
    await plant({
      invoices: [{ ...(odd.renewal.event.data.object as object), id: odd.renewal.id, lines: null }],
    });
    const cases: [Awaited<ReturnType<typeof pastDue>>, Partial<BillingDeps>, string][] = [
      [await pastDue(), { stripe: closed }, 'error'],
      [await pastDue(), { platform: refusing }, 'INVALID_BATCH'],
      [odd, {}, 'error'],
    ];
    for (const [paying, broken, code] of cases) {
      resetReportThrottle();
      const { messages, report } = reporter();
      const { event, id } = paying.renewal;
      expect(await onBillingEvent(event, { ...deps(), ...broken, report })).toBe(true);
      expect(await pastDueOf(paying.tenantId)).toBeNull();
      expect(await recorded(event.id)).toBe(true);
      expect(await stored(id)).toEqual([]);
      // The type and a code: no customer, no amount. Another delivery is not told again.
      expect(messages).toEqual([`billing: the revenue of invoice.paid was not stored (${code})`]);
      await onBillingEvent(event, { ...deps(), ...broken, report });
      expect(messages).toHaveLength(1);
    }
  });

  it('Stripe that answers after 6 seconds, or slowly each time, holds an event for 5', async () => {
    const answers: Record<string, Answer> = {
      late: (_, res) => void setTimeout(() => res.end('{}'), 6000),
      // Four calls of 2 seconds each: the time is one for all of them.
      each: (req, res) => {
        const timer = setTimeout(() => passOn(req, res), 2000);
        // The caller gives up after 5 seconds, in the middle of a call.
        res.on('close', () => clearTimeout(timer));
      },
      // Never silent, never done: every byte would start the client's own timeout again.
      drip: (_, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        const timer = setInterval(() => res.write(' '), 300);
        res.on('close', () => clearInterval(timer));
      },
    };
    const slow = await pastDue();
    const dripping = await pastDue();
    const renewal = await quietRenewal();
    const refund = await refundOf(renewal.id);
    const cases: [string, Stripe.Event][] = [
      ['late', slow.renewal.event],
      ['drip', dripping.renewal.event],
      ['each', chargeEvent(refund)],
    ];
    const told: Record<string, string[]> = {};
    await Promise.all(
      cases.map(async ([kind, event]) => {
        const stripe = await clientOf(answers[kind] as Answer);
        const { messages, report } = reporter();
        const started = performance.now();
        expect(await onBillingEvent(event, { ...deps(), stripe, report })).toBe(true);
        const took = performance.now() - started;
        expect(took).toBeGreaterThan(4900);
        expect(took).toBeLessThan(5900);
        told[kind] = messages;
      }),
    );
    // The two of one type share one report, which goes out with whichever ends first.
    expect([...(told.late ?? []), ...(told.drip ?? [])]).toEqual([
      expect.stringContaining('(STRIPE_TIMEOUT)'),
    ]);
    expect(told.each).toEqual([expect.stringContaining('(STRIPE_TIMEOUT)')]);
    expect(await pastDueOf(slow.tenantId)).toBeNull();
    expect(await pastDueOf(dripping.tenantId)).toBeNull();
    expect(await stored(slow.renewal.id, dripping.renewal.id, renewal.id, refund.id)).toEqual([]);
  }, 30_000);

  it('Stripe that cannot be reached at all: the event is not done, and the next delivery does it', async () => {
    const paying = await pastDue();
    const { event, id } = paying.renewal;
    const stripe = createStripeClient({ mockUrl: 'http://127.0.0.1:1' });
    resetReportThrottle();
    const { messages, report } = reporter();
    await expect(onBillingEvent(event, { ...deps(), stripe, report })).rejects.toThrow(
      'connection',
    );
    expect(messages).toHaveLength(1);
    expect(await recorded(event.id)).toBe(false);
    expect(await pastDueOf(paying.tenantId)).not.toBeNull();
    expect(await onBillingEvent(event, deps())).toBe(true);
    expect(await pastDueOf(paying.tenantId)).toBeNull();
    expect(await stored(id)).toHaveLength(1);
  });

  it('a charge that paid two invoices is reported, not guessed', async () => {
    const [one, two] = [await quietRenewal(), await quietRenewal()];
    const refund = await refundOf(one.id);
    const intent = refund.payment_intent as string;
    await plant({
      invoice_payments: [paymentOf(two.id, { type: 'payment_intent', payment_intent: intent })],
    });
    await expect(putChargeRefunds(deps(), refund.charge as string)).rejects.toThrow('several');
    expect(await stored(refund.id)).toEqual([]);
  });
});

function paymentOf(invoice: string, payment: Record<string, string>) {
  return {
    id: sid('inpay'),
    object: 'invoice_payment',
    invoice,
    created: 1_780_000_000,
    status: 'paid',
    payment,
  };
}

/** Subscriptions of the shared company, beside its own. */
async function subscribe(...ids: string[]) {
  await withConn('migrator', 'platform', async (c) => {
    for (const id of ids) {
      await c.query(
        `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status)
         values ($1::uuid, 'standard', $2::uuid, $3, 'canceled')`,
        [newId(), company.tenantId, id],
      );
    }
  });
}

describe('long invoices', () => {
  it('reads every page of the lines and stores more rows than one batch holds', async () => {
    const story = MONEY_STORIES[0] as MoneyStory;
    const [id, subscription] = [sid('in'), sid('sub')];
    await subscribe(subscription);
    const lines = Array.from({ length: 620 }, (_, i) => ({
      ...story.lines[0],
      id: `il_${id}_${i}`,
      amount: 100,
      invoice: id,
    }));
    const total = 62_000;
    await plant({
      invoices: [
        {
          ...story.invoice,
          id,
          parent: { type: 'subscription_details', subscription_details: { subscription } },
          total,
          total_excluding_tax: total,
          amount_paid: total,
          lines: { object: 'list', data: lines.slice(0, 10), has_more: true },
        },
      ],
      lines,
    });
    expect(await putInvoiceRevenue(deps(), id)).toEqual({ added: 620, skipped: null });
    expect(await putInvoiceRevenue(deps(), id)).toEqual({ added: 0, skipped: null });
    expect(await sums(id)).toEqual({ invoice: total });
  });
});

describe('the money stories, sent as events', () => {
  /** The story with ids of this run. */
  const own = (story: MoneyStory): MoneyStory =>
    JSON.parse(JSON.stringify(story).replace(/_ms(?=\d\d)/g, `_${RUN}ms`));
  const stories = MONEY_STORIES.map(own);

  beforeAll(async () => {
    // The company's row of every subscription, also where the story ends without a revenue row: the
    // company is known then. The stand-in has them as ended too: a payment of one that is not the
    // current one is looked up, in case it charges beside that (`secondInEvent`).
    const subscriptions = stories.map((s) => subscriptionOfInvoice(s.invoice) as string);
    await subscribe(...new Set(subscriptions));
    const { state } = rig.mock;
    for (const id of subscriptions) {
      const ended = structuredClone(state.subscriptions.get(company.subscriptionId));
      state.subscriptions.set(id, { ...ended, id, status: 'canceled' } as never);
    }
  });

  it.each(stories.map((story, i) => ({ ...story, i })))('$id: $title', async (story) => {
    const { invoice, i } = story;
    const charge = invoice.id.replace('in_', 'ch_');
    // Every second charge has no payment intent; its payment then names the charge itself.
    const intent = i % 2 ? null : invoice.id.replace('in_', 'pi_');
    const has = (source: string, id: string) =>
      story.returns.some((r) => r.source === source && r.id === id);
    const at = { created: invoice.created, charge, payment_intent: intent };
    const refunds = [
      ...story.returns
        .filter((r) => r.source === 'refund')
        .map(({ id, amount }) => ({
          ...at,
          id,
          amount,
          status: has('refund_failed', id) ? 'failed' : 'succeeded',
        })),
      ...(story.noRow ?? []).filter((r) => r.object === 'refund').map((r) => ({ ...at, ...r })),
    ];
    const disputes = [
      ...story.returns
        .filter((r) => r.source === 'dispute')
        .map(({ id, amount }) => ({
          ...at,
          id,
          amount,
          balance_transactions: [
            { amount: -amount },
            ...(has('dispute_won', id) ? [{ amount }] : []),
          ],
        })),
      ...(story.noRow ?? [])
        .filter((r) => r.object === 'dispute')
        .map((r) => ({ ...at, ...r, balance_transactions: [] })),
    ];
    const charges = [{ id: charge, created: invoice.created, payment_intent: intent }];
    await plant({
      invoices: [invoice],
      lines: { [invoice.id]: story.lines },
      charges,
      invoice_payments: [
        paymentOf(
          invoice.id,
          intent ? { type: 'payment_intent', payment_intent: intent } : { type: 'charge', charge },
        ),
      ],
      refunds,
      disputes,
    });
    const events = [
      buildEvent('invoice.paid', invoice),
      ...(refunds.length > 0 ? [buildEvent('charge.refunded', charges[0])] : []),
      ...refunds.map((r) =>
        buildEvent(r.status === 'failed' ? 'refund.failed' : 'refund.updated', r),
      ),
      ...disputes.map((d) => buildEvent('charge.dispute.funds_withdrawn', d)),
    ];
    await deliver(...(i % 4 < 2 ? events : events.reverse()));

    const ids = [invoice, ...refunds, ...disputes].map((o) => o.id);
    const key = (r: { source: string; sourceId: string; line: string }) =>
      `${r.source} ${r.sourceId} ${r.line}`;
    const byKey = <T extends Parameters<typeof key>[0]>(rows: readonly T[]) =>
      [...rows].sort((a, b) => (key(a) < key(b) ? -1 : 1));
    const expected = story.rows.map(({ invoice: _i, subscription: _s, ...row }) => ({
      ...row,
      tenantId: company.tenantId,
      userId: company.ownerId,
    }));
    expect(byKey(await stored(...ids))).toEqual(byKey(expected));
  });

  it('twelve lines over two pages: the last two are asked for and stored', async () => {
    const story = stories.find((s) => s.id === 'MS15') as MoneyStory;
    const calls = await callsDuring(() => putInvoiceRevenue(deps(), story.invoice.id));
    expect(calls).toEqual([
      `GET /v1/invoices/${story.invoice.id}`,
      `GET /v1/invoices/${story.invoice.id}/lines`,
    ]);
    expect(await stored(story.invoice.id)).toHaveLength(12);
  });
});
