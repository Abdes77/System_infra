// TUI26S02f: only the invoice that was paid counts (autobuild/SPEC.md D16). Stripe gave up charging, somebody
// pays, and Stripe ends the subscription: the workspace is open to the end of the period that this invoice was
// for, and of no other. Told by the events of Stripe through the whole app, in every order and each twice;
// Stripe is the stand-in, no live call. Days pass by moving back what is known (`ended-support.ts`).
import { type PlatformApi, platformApi } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { resetReportThrottle } from '@erp/jobs/testing';
import type Stripe from 'stripe';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { INVOICE_KIND } from '../../src/advertising/funds/invoice.ts';
import {
  type BillingDeps,
  billingChanges,
  createCheckout,
  onBillingEvent,
  subscriptionFields,
} from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import { unique } from '../request-path/support.ts';
import { platformSql } from './advance-support.ts';
import { atStripe, clockOf, daysPass, endOf, rowOf, stateOf } from './ended-support.ts';
import {
  type BillingRig,
  billingRig,
  buildEvent,
  ensureStandardPlan,
  fixture,
  paidTenant,
  startSignup,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: BillingRig;
beforeAll(async () => {
  await ensureStandardPlan();
  rig = await billingRig();
}, 60_000);
afterAll(() => rig?.close());
beforeEach(() => resetReportThrottle());

const DAY_S = 86_400;
const nowS = () => Math.floor(Date.now() / 1000);
type Json = Record<string, unknown>;
type Event = ReturnType<typeof buildEvent>;

async function told(event: unknown, processed = true) {
  const res = await rig.post(event);
  expect([res.status, await res.json()]).toEqual([200, { received: true, processed }]);
}
/** The same news in an event of its own. */
const again = (event: Event): Event => ({
  ...buildEvent(event.type, event.data.object),
  created: event.created,
});

const SHUT = { state: 'shut', stage: 'shut' };
/** Open until `days` from now, but for the minutes a test takes. */
async function opensFor(tenantId: string, days: number, label = '') {
  const { openUntil } = await endOf(tenantId);
  expect(openUntil, label).not.toBeNull();
  const off = ((openUntil as Date).getTime() - Date.now()) / (DAY_S * 1000) - days;
  expect(Math.abs(off), `${label}: ${off} days off`).toBeLessThan(0.01);
  expect(await stateOf(tenantId), label).toMatchObject({ state: 'active', stage: 'ok' });
}

/** A line of the plan: its period from now, in days. */
const regular = (id: string, from: number, to: number, amount = 9000): Json => ({
  id: `il_${unique('l')}`,
  object: 'line_item',
  amount,
  currency: 'eur',
  parent: {
    type: 'subscription_item_details',
    subscription_item_details: { subscription: id, subscription_item: 'si_1', proration: false },
  },
  period: { start: nowS() + from * DAY_S, end: nowS() + to * DAY_S },
  quantity: 2,
});
/** A line of something else on an invoice of the subscription: a proration, or a fee. */
const item = (id: string, from: number, to: number, proration: boolean, amount = 500): Json => ({
  ...regular(id, from, to, amount),
  parent: {
    type: 'invoice_item_details',
    invoice_item_details: { invoice_item: 'ii_1', subscription: id, proration },
  },
});

/** An invoice of the subscription at Stripe that is open, with these lines; it was tried. */
function owes(id: string, lines: Json[], more: Json = {}): string {
  const invoice = structuredClone(fixture('invoice.paid').data.object) as Json;
  const total = lines.reduce((sum, line) => sum + (line.amount as number), 0);
  Object.assign(invoice, { id: `in_${unique('i')}`, created: nowS(), status: 'open' });
  Object.assign(invoice, { customer: atStripe(rig, id).customer, total, amount_due: total });
  Object.assign(invoice, { total_excluding_tax: total, total_taxes: [], amount_paid: 0 });
  Object.assign(invoice, { status_transitions: {}, parent: ofSubscription(id) });
  invoice.lines = { object: 'list', data: lines, has_more: false, url: '' };
  Object.assign(invoice, more);
  rig.mock.state.invoices.set(invoice.id as string, invoice as never);
  return invoice.id as string;
}
const ofSubscription = (id: string): Json => ({
  type: 'subscription_details',
  subscription_details: { metadata: {}, subscription: id },
});

/** Somebody pays it at Stripe; `invoice.paid`, to be told by hand. A moment later than all that is known. */
async function pays(invoiceId: string): Promise<Event> {
  await rig.hold(() => rig.mock.payInvoice(invoiceId));
  const paid = buildEvent('invoice.paid', rig.mock.state.invoices.get(invoiceId));
  return { ...paid, created: nowS() + 2 };
}

/** A workspace; its subscription runs in a period of `days` more days at Stripe, which our row knows. */
async function customer(days: number) {
  const t = await paidTenant(rig);
  // The month it was bought with is paid, and over when the period of `days` begins.
  await platformSql(
    `update platform.billing_end_checks set paid_until = now() - interval '1 minute'
      where stripe_subscription_id = $1 and paid_until > now()`,
    [t.subscriptionId],
  );
  await runsFor(t.tenantId, t.subscriptionId, days);
  return { tenantId: t.tenantId, id: t.subscriptionId };
}
async function runsFor(tenantId: string, id: string, days: number) {
  Object.assign(atStripe(rig, id).items.data[0] ?? {}, {
    current_period_start: nowS() - 60,
    current_period_end: nowS() + days * DAY_S,
  });
  await saveSubscription(tenantId, 'standard', subscriptionFields(atStripe(rig, id) as never));
}
/** Another subscription of the workspace, with a period of `days` more days. */
async function another(tenantId: string, like: string, days: number): Promise<string> {
  const sub = structuredClone(atStripe(rig, like));
  Object.assign(sub, { id: `sub_${unique('b')}`, latest_invoice: null });
  rig.mock.state.subscriptions.set(sub.id, sub);
  await runsFor(tenantId, sub.id, days);
  return sub.id;
}
/** Stripe gives it up; told. */
async function givenUp(id: string) {
  Object.assign(atStripe(rig, id), { status: 'unpaid' });
  await told(buildEvent('customer.subscription.updated', atStripe(rig, id)));
  expect(await rowOf(id)).toMatchObject({ status: 'unpaid' });
}
/** Stripe ends it now, asked by nobody: the event, to be told by hand. */
function ends(id: string): Event {
  Object.assign(atStripe(rig, id), { status: 'canceled', canceled_at: nowS(), ended_at: nowS() });
  return buildEvent('customer.subscription.deleted', atStripe(rig, id));
}
/** The orders in which a payment and an end are told, each once or twice. */
const ORDERS = [
  'end paid',
  'paid end',
  'paid paid end end paid',
  'end end paid paid',
  'paid end end paid',
];

describe('the two ways that were left (TUI26S02e, review)', () => {
  it.each([
    ['a small one, for something else', (id: string) => [item(id, -3, -3, false)]],
    ['an older one, for last month', (id: string) => [regular(id, -33, -3, 1500)]],
  ])(
    'a yearly subscription is `unpaid` and %s is paid: 14 days, no year',
    async (_, lines) => {
      for (const order of ORDERS) {
        const t = await customer(300);
        owes(t.id, [regular(t.id, -1, 300)]);
        const small = owes(t.id, lines(t.id));
        await givenUp(t.id);
        const paid = await pays(small);
        const end = ends(t.id);
        for (const what of order.split(' ')) await told(again(what === 'end' ? end : paid));
        expect(await clockOf(t.tenantId)).toBeNull();
        await opensFor(t.tenantId, 14, order);
        await daysPass(rig, t.tenantId, [t.id], 14.1);
        expect(await stateOf(t.tenantId), order).toMatchObject(SHUT);
      }
    },
    60_000,
  );

  it('two are left behind and one is paid: the period of that one, not the longer one of the other', async () => {
    for (const order of ['a b paid', 'b a paid', 'paid a b', 'a paid b', 'b paid a a paid b']) {
      const t = await customer(300);
      const b = await another(t.tenantId, t.id, 25);
      owes(t.id, [regular(t.id, -1, 300)]);
      const month = owes(b, [regular(b, -5, 25, 1500)]);
      await givenUp(t.id);
      await givenUp(b);
      const events = { paid: await pays(month), a: ends(t.id), b: ends(b) };
      for (const what of order.split(' ')) await told(again(events[what as keyof typeof events]));
      await opensFor(t.tenantId, 25, order);
      await daysPass(rig, t.tenantId, [t.id, b], 25.1);
      expect(await stateOf(t.tenantId), order).toMatchObject(SHUT);
    }
  }, 60_000);
});

/** `a` of 300 days is given up with its own invoice open; `lines` are on another one, which is paid. */
async function paysAnother(lines: (id: string) => Json[], more: Json = {}) {
  const t = await customer(300);
  const own = owes(t.id, [regular(t.id, -1, 300)]);
  const other = owes(t.id, lines(t.id), more);
  await givenUp(t.id);
  return { ...t, own, other };
}
/** Tells the payment and the end in this order. */
async function tell(order: string, { paid, end }: { paid: Event; end: Event }) {
  for (const what of order.split(' ')) await told(again(what === 'end' ? end : paid));
}

describe('what an invoice names', () => {
  it.each<[string, (id: string) => Json[], Json]>([
    ['zero', (id) => [regular(id, -1, 300, 0)], {}],
    ['zero after its discount', (id) => [regular(id, -1, 300)], { total: 0, amount_due: 0 }],
    [
      'a plan for nothing beside a fee',
      (id) => [
        { ...regular(id, -1, 300), discount_amounts: [{ amount: 9000, discount: 'di_1' }] },
        item(id, 0, 0, false),
      ],
      { total: 500, amount_due: 500 },
    ],
    [
      'prorations only, as Stripe writes them on either kind of line',
      (id) => {
        const line = regular(id, 0, 300, 700);
        const details = { subscription: id, subscription_item: 'si_1', proration: true };
        const parent = {
          type: 'subscription_item_details',
          subscription_item_details: details,
        };
        return [{ ...line, parent }, item(id, 0, 300, true)];
      },
      {},
    ],
    ['a separate item with the dates of the year', (id) => [item(id, -1, 300, false)], {}],
  ])(
    '%s: no period, in any order',
    async (_, lines, more) => {
      for (const order of ORDERS) {
        const t = await paysAnother(lines, more);
        await tell(order, { paid: await pays(t.other), end: ends(t.id) });
        await opensFor(t.tenantId, 14, order);
      }
    },
    60_000,
  );

  it('one without a subscription: nothing at all, not the 14 days either', async () => {
    const t = await paysAnother((id) => [regular(id, -1, 300)], { parent: null });
    const [paid, end] = [await pays(t.other), ends(t.id)];
    await told(again(paid));
    await told(end);
    await daysPass(rig, t.tenantId, [t.id], 3);
    await told({ ...again(paid), created: nowS() + 9 });
    await opensFor(t.tenantId, 11);
  });

  it.each([
    ['a month', 25],
    ['a year', 300],
  ])(
    '%s, with a proration and a fee beside it: that period, to its last day',
    async (_, days) => {
      for (const order of ORDERS) {
        const t = await customer(days);
        const own = owes(t.id, [
          item(t.id, -9, days + 40, true, -200),
          regular(t.id, -1, days),
          item(t.id, 0, days + 90, false),
        ]);
        await givenUp(t.id);
        await tell(order, { paid: await pays(own), end: ends(t.id) });
        await opensFor(t.tenantId, days, order);
        await daysPass(rig, t.tenantId, [t.id], days - 0.1);
        expect(await stateOf(t.tenantId), order).toMatchObject({ state: 'active' });
        await daysPass(rig, t.tenantId, [t.id], 0.2);
        expect(await stateOf(t.tenantId), order).toMatchObject(SHUT);
      }
    },
    60_000,
  );

  it('two are left behind and both are paid: to the end of the longer one, whichever is told last', async () => {
    for (const order of ['a b year month', 'month a b year', 'year month a b', 'b year a month']) {
      const t = await customer(300);
      const b = await another(t.tenantId, t.id, 25);
      const [year, month] = [
        owes(t.id, [regular(t.id, -1, 300)]),
        owes(b, [regular(b, -5, 25, 1500)]),
      ];
      await givenUp(t.id);
      await givenUp(b);
      const events: Record<string, Event> = {
        year: await pays(year),
        month: await pays(month),
        a: ends(t.id),
        b: ends(b),
      };
      for (const what of order.split(' ')) await told(again(events[what] as Event));
      await opensFor(t.tenantId, 300, order);
    }
  }, 60_000);

  it('the payment is older than what the clock knows: the period counts, and the cached state goes', async () => {
    const t = await customer(300);
    const own = owes(t.id, [regular(t.id, -1, 300)]);
    const small = owes(t.id, [item(t.id, 0, 0, false)]);
    await givenUp(t.id);
    const [later, paid] = [await pays(small), await pays(own)];
    await told(ends(t.id));
    await told({ ...later, created: nowS() + 9 });
    await opensFor(t.tenantId, 14);
    const changes = billingChanges();
    await told({ ...paid, created: nowS() - 600 });
    expect(billingChanges()).toBeGreaterThan(changes);
    await opensFor(t.tenantId, 300);
  });

  it('while the debt of another one runs: the clock goes on; once that is paid too, the period counts', async () => {
    const t = await customer(300);
    const b = await another(t.tenantId, t.id, 25);
    const own = owes(t.id, [regular(t.id, -1, 300)]);
    const month = owes(b, [regular(b, -5, 25, 1500)]);
    await told(buildEvent('invoice.payment_failed', rig.mock.state.invoices.get(month)));
    const since = await clockOf(t.tenantId);
    expect(since).not.toBeNull();
    await givenUp(t.id);
    await givenUp(b);
    await told(ends(t.id));
    await told(ends(b));
    await told(await pays(own));
    expect(await clockOf(t.tenantId)).toEqual(since);
    expect(await stateOf(t.tenantId)).toMatchObject({ state: 'past_due' });
    await told({ ...(await pays(month)), created: nowS() + 9 });
    expect(await clockOf(t.tenantId)).toBeNull();
    await opensFor(t.tenantId, 300);
  });
});

describe('the first invoice of a signup', () => {
  /** Paid at the payment page, with nothing told yet: Stripe's events, to be told by hand. */
  async function bought() {
    const signup = await startSignup(2);
    const urls = { successUrl: 'https://app.erp.test/done', cancelUrl: 'https://app.erp.test/no' };
    const checkout = await createCheckout(
      { signupId: signup.id, seats: 2, ...urls },
      { stripe: rig.stripe },
    );
    const from = rig.held.length;
    await rig.hold(() =>
      fetch(`${rig.mock.url}/checkout/${checkout.id}/pay`, { method: 'POST', redirect: 'manual' }),
    );
    const events = rig.held.slice(from).map((payload) => JSON.parse(payload) as Event);
    const id = rig.mock.state.sessions.get(checkout.id)?.subscription as string;
    const event = (type: string) => {
      const found = events.find((one) => one.type === type);
      if (!found) throw new Error(`the stand-in sent no ${type}`);
      return found;
    };
    return {
      id,
      paid: event('invoice.paid'),
      made: event('checkout.session.completed'),
      tenantOf: async () => (await platformApi().signup_get(signup.id))?.tenantId as string,
    };
  }

  it.each(['paid made', 'made paid', 'paid paid made paid'])(
    'told in the order "%s": what he paid counts, though a small invoice failed since',
    async (order) => {
      const t = await bought();
      for (const what of order.split(' ')) await told(again(what === 'paid' ? t.paid : t.made));
      const tenantId = await t.tenantOf();
      const small = owes(t.id, [item(t.id, 0, 0, false)]);
      await givenUp(t.id);
      const [paid, end] = [await pays(small), ends(t.id)];
      await told(end);
      await told(paid);
      await opensFor(tenantId, 30, order);
    },
  );

  it('its Checkout makes the workspace in the very moment the period is noted: noted all the same', async () => {
    const t = await bought();
    const asked: (string | null)[] = [];
    const platform = new Proxy(platformApi(), {
      get: (api, key) =>
        key !== 'billing_invoice_paid'
          ? Reflect.get(api, key)
          : async (...args: Parameters<PlatformApi['billing_invoice_paid']>) => {
              asked.push(args[0]);
              if (args[0] === null) await told(t.made);
              return api.billing_invoice_paid(...args);
            },
    });
    const deps: BillingDeps = { stripe: rig.stripe, platform };
    expect(await onBillingEvent(t.paid as never, deps)).toBe(true);
    expect(asked).toEqual([null, await t.tenantOf()]);
    const [row] = await platformSql(
      `select c.paid_until = s.period_end as whole from platform.billing_end_checks c
         join auth.subscription s using (stripe_subscription_id) where stripe_subscription_id = $1`,
      [t.id],
    );
    expect(row).toEqual({ whole: true });
  });

  it('a subscription that is nobody’s of ours leaves nothing behind', async () => {
    const t = await bought();
    const invoice = structuredClone(t.paid.data.object) as { parent: Json };
    const metadata = { signupId: '00000000-0000-7000-8000-000000000000' };
    Object.assign(atStripe(rig, t.id), { metadata });
    Object.assign(invoice.parent.subscription_details as Json, { metadata });
    await told(buildEvent('invoice.paid', invoice));
    const rows = await platformSql(
      'select 1 from platform.billing_end_checks where stripe_subscription_id = $1',
      [t.id],
    );
    expect(rows).toEqual([]);
  });
});

describe('an event that does not carry the facts', () => {
  /** Applies the event as the webhook does, with what is changed; what was reported, and the calls to Stripe. */
  async function applied(event: Event, more: Partial<BillingDeps> = {}) {
    const [reports, calls]: [string[], string[]] = [[], []];
    const deps: BillingDeps = { stripe: rig.stripe, platform: platformApi(), ...more };
    deps.report = (error) => void reports.push(`${error.name}: ${error.message}`);
    const note = (r: Stripe.RequestEvent) => calls.push(`${r.method} ${r.path.split('?')[0]}`);
    rig.stripe.on('request', note);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const done = await onBillingEvent(event as never, deps).catch((e: Error) => e.message);
      return { done, calls, reports: reports.filter((text) => text.includes('the period')) };
    } finally {
      rig.stripe.off('request', note);
      quiet.mockRestore();
    }
  }
  /** The event as another shape of the API tells it: without what a line is for, or a page of the lines only. */
  const lacking = (event: Event, how: 'old shape' | 'one page' | 'no lines'): Event => {
    const told = structuredClone(event) as Event & { data: { object: { lines?: Json } } };
    const { lines } = told.data.object as { lines: { data: Json[]; has_more: boolean } };
    if (how === 'no lines') delete told.data.object.lines;
    if (how === 'old shape') for (const line of lines.data) delete line.parent;
    if (how === 'one page') Object.assign(lines, { data: lines.data.slice(0, 1), has_more: true });
    return again(told);
  };
  /** A yearly one that was given up and ended, its own invoice paid. */
  async function ended() {
    const t = await customer(300);
    const own = owes(t.id, [item(t.id, 0, 0, false), regular(t.id, -1, 300)]);
    await givenUp(t.id);
    const paid = await pays(own);
    await told(ends(t.id));
    return { ...t, own, paid };
  }
  /** Stripe, whose invoices are not to be had. */
  const silent = (retrieve: () => Promise<never>) =>
    new Proxy(rig.stripe, {
      get: (stripe, key) =>
        key === 'invoices'
          ? Object.assign(Object.create(stripe.invoices), { retrieve })
          : Reflect.get(stripe, key),
    });

  it('the event has them: Stripe is asked for what is stored as revenue and for nothing else', async () => {
    const t = await ended();
    const got = await applied(again(t.paid));
    expect(got).toEqual({ done: true, calls: [`GET /v1/invoices/${t.own}`], reports: [] });
    await opensFor(t.tenantId, 300);
  });

  it('it has them and a clock runs: the invoice is not read once more', async () => {
    const t = await customer(300);
    const own = owes(t.id, [regular(t.id, -1, 300)]);
    await told(buildEvent('invoice.payment_failed', rig.mock.state.invoices.get(own)));
    await givenUp(t.id);
    const { calls } = await applied(await pays(own));
    expect(await clockOf(t.tenantId)).toBeNull();
    expect(calls.filter((call) => call === `GET /v1/invoices/${own}`)).toHaveLength(1);
  });

  it.each(['old shape', 'one page', 'no lines'] as const)(
    '%s: read at Stripe by its id, once',
    async (how) => {
      const t = await ended();
      const got = await applied(lacking(t.paid, how));
      const invoice = `GET /v1/invoices/${t.own}`;
      expect(got).toEqual({ done: true, calls: [invoice, invoice], reports: [] });
      await opensFor(t.tenantId, 300, how);
    },
  );

  it('more lines than Stripe hands over at once: every page is read', async () => {
    const t = await customer(300);
    const fees = Array.from({ length: 14 }, () => item(t.id, 0, 0, false));
    const own = owes(t.id, [...fees, regular(t.id, -1, 300)]);
    await givenUp(t.id);
    const paid = await pays(own);
    await told(ends(t.id));
    expect(await applied(lacking(paid, 'one page'))).toMatchObject({ done: true, reports: [] });
    await opensFor(t.tenantId, 300);
  });

  it('Stripe does not say it either: done, no period, nothing taken away; staff are told by the ids alone', async () => {
    const t = await ended();
    Object.assign(rig.mock.state.invoices.get(t.own) as object, {
      lines: { object: 'list', data: [], has_more: false, url: '' },
    });
    await daysPass(rig, t.tenantId, [t.id], 4);
    await opensFor(t.tenantId, 10);
    const event = { ...lacking(t.paid, 'no lines'), created: nowS() + 5 };
    const got = await applied(event);
    expect(got.done).toBe(true);
    expect(got.reports).toEqual([
      `Error: billing: the period invoice ${t.own} paid is not known (NO_PERIOD)`,
    ]);
    // The payment opens it for 14 days, whatever it was for (D6).
    await opensFor(t.tenantId, 14);
    // Throttled: another one within ten minutes is not reported.
    const next = { ...lacking(t.paid, 'no lines'), created: nowS() + 6 };
    expect(await applied(next)).toMatchObject({ done: true, reports: [] });
  });

  it.each([
    ['fails', () => Promise.reject(Object.assign(new Error('no answer'), { code: 'ECONNRESET' }))],
    ['never comes', () => new Promise<never>(() => {})],
  ])(
    'the answer of Stripe %s: the clock does its work, nothing is lost, and the second delivery makes it good',
    async (_, retrieve) => {
      const t = await ended();
      await daysPass(rig, t.tenantId, [t.id], 4);
      const event = { ...lacking(t.paid, 'old shape'), created: nowS() + 5 };
      const first = await applied(event, { stripe: silent(retrieve) });
      expect(first.done).not.toBe(true);
      expect(first.reports).toHaveLength(1);
      expect(first.reports[0]).toContain(`the period invoice ${t.own} paid is not known`);
      await opensFor(t.tenantId, 14);
      expect(await applied(event)).toMatchObject({ done: true, reports: [] });
      await opensFor(t.tenantId, 296);
      expect(await applied(event)).toMatchObject({ done: false });
    },
    30_000,
  );

  it('advertising money: none of its events says a word to the clock or of a period', async () => {
    const t = await customer(300);
    await givenUp(t.id);
    const advert = owes(t.id, [regular(t.id, -1, 300)], {
      metadata: { kind: INVOICE_KIND, tenantId: t.tenantId },
    });
    await told(ends(t.id));
    const [was, clockAt] = [
      await endOf(t.tenantId),
      await platformApi().billing_clock_at(t.tenantId),
    ];
    const paid = await pays(advert);
    const said: string[] = [];
    const platform = new Proxy(platformApi(), {
      get: (api, key) => {
        if (/^billing_(clock|end|invoice)/.test(String(key))) said.push(String(key));
        return Reflect.get(api, key);
      },
    }) as PlatformApi;
    await applied(paid, { platform });
    expect(said).toEqual([]);
    expect(await endOf(t.tenantId)).toEqual(was);
    expect(await platformApi().billing_clock_at(t.tenantId)).toEqual(clockAt);
  });
});
