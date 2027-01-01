// What a change of plan or seats costs now and next (TUI08S13a), through `billing.preview` and
// `billing.change` against the stand-in of tools/stripe-mock, whose rules for a price with another
// interval are those of Stripe's pages (cited there and in src/billing/stripe.ts). Every workspace
// here pays 15.00 EUR a month for each of 2 seats, and half of its period is over. Its price is the
// one of `plans.month`: only a public plan can be asked for, and `standard` is not public here.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  ChangePreviewError,
  type CheckedChange,
  previewChange,
  previewPlanChange,
  stripeClient,
} from '../../src/billing/index.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { answers, line, NOW, preview } from './preview-support.ts';
import {
  type BillingRig,
  billingRig,
  ensureStandardPlan,
  grantSelfService,
  paidTenant,
  planKeyOf,
  testPlan,
} from './support.ts';

const DAY = 86_400;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

interface Amount {
  amount: number;
  currency: string;
}
interface Preview {
  dueNow: Amount;
  credit?: Amount;
  next: Amount & { at: string };
  ends?: boolean;
  openInvoice?: boolean;
  prorationDate: number;
}
interface Workspace {
  tenantId: string;
  subscriptionId: string;
  call: (procedure: string, input?: unknown) => Promise<{ status: number; data: unknown }>;
}

let rig: BillingRig;
/** The workspace of the previews; what changes something makes its own. */
let shared: Workspace;
const plans = {
  month: '',
  dear: '',
  cheap: '',
  dearYear: '',
  cheapYear: '',
  dollar: '',
  forint: '',
  dinar: '',
  unlisted: '',
};

async function priced(prefix: string, price: Record<string, unknown>): Promise<string> {
  const key = await testPlan(rig, prefix);
  const res = await fetch(`${rig.mock.url}/mock/prices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lookup_key: key, ...price }),
  });
  expect(res.status).toBe(200);
  return key;
}

async function workspace(): Promise<Workspace> {
  const paid = await paidTenant(rig, 2);
  await grantSelfService(paid.tenantId);
  const owner = await signInAs(paid.ownerEmail, paid.host);
  const { tenantId, subscriptionId } = paid;
  arrange(subscriptionId);
  return {
    tenantId,
    subscriptionId,
    call: (procedure, input) => testApp().as(owner, paid.host).call(procedure, input),
  };
}

const priceOf = (key: string) =>
  [...rig.mock.state.prices.values()].find((price) => price.lookup_key === key);

/** Sets the subscription as the stand-in holds it: half of its period over. */
function arrange(
  subscriptionId: string,
  {
    mode = 'flexible',
    plan = plans.month,
    status = 'active',
  }: { mode?: 'classic' | 'flexible'; plan?: string; status?: string } = {},
): { start: number; end: number } {
  const sub = rig.mock.state.subscriptions.get(subscriptionId);
  const price = structuredClone(priceOf(plan));
  const length = price.recurring.interval === 'year' ? YEAR : MONTH;
  const start = Math.floor(Date.now() / 1000) - length / 2;
  const end = start + length;
  Object.assign(sub, {
    status,
    billing_mode: { type: mode },
    billing_cycle_anchor: start,
    trial_start: status === 'trialing' ? start : null,
    trial_end: status === 'trialing' ? end : null,
  });
  Object.assign(sub.items.data[0], {
    price,
    quantity: 2,
    current_period_start: start,
    current_period_end: end,
  });
  rig.mock.state.pending.delete(subscriptionId);
  return { start, end };
}

async function ask(ws: Workspace, planKey: string, seats = 2): Promise<Preview> {
  const res = await ws.call('billing.preview', { planKey, seats });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Preview;
}

const eur = (amount: number): Amount => ({ amount, currency: 'eur' });
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
/** What is left at `at` of an amount for the period from `start` to `end`. */
const rest = (amount: number, at: number, { start, end }: { start: number; end: number }) =>
  Math.round(amount * ((end - at) / (end - start)));
const issuesOf = (data: unknown) =>
  (data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues;

/** What Stripe did so far for the subscription: the changes it made and its invoices. */
const done = (ws: Workspace) => ({
  updates: (rig.mock.state.events as { type: string }[]).filter(
    (event) => event.type === 'customer.subscription.updated',
  ).length,
  invoices: rig.mock.state.invoices.size as number,
  pending: (rig.mock.state.pending.get(ws.subscriptionId) ?? []).length as number,
});
const lastInvoice = (ws: Workspace) =>
  rig.mock.state.invoices.get(rig.mock.state.subscriptions.get(ws.subscriptionId).latest_invoice);

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await ensureStandardPlan();
  plans.dear = await priced('cpdear', { unit_amount: 3000 });
  plans.cheap = await priced('cpcheap', { unit_amount: 1000 });
  plans.month = await priced('cpmonth', { unit_amount: 1500 });
  // `month` is 180.00 a year: the one costs more a year, the other less.
  plans.dearYear = await priced('cpdearyear', { unit_amount: 24_000, interval: 'year' });
  plans.cheapYear = await priced('cpcheapyear', { unit_amount: 12_000, interval: 'year' });
  plans.dollar = await priced('cpdollar', { unit_amount: 3000, currency: 'usd' });
  // 2,990.50 HUF: a part of our unit, so the price is said as 2,991 and never as less.
  plans.forint = await priced('cpforint', { unit_amount: 299_050, currency: 'huf' });
  plans.dinar = await priced('cpdinar', { unit_amount: 5000, currency: 'kwd' });
  plans.unlisted = await priced('cpunlisted', { unit_amount: 5000, currency: 'lyd' });
  shared = await workspace();
}, 60_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

describe('month to year', () => {
  it.each(['cheapYear', 'dearYear'] as const)(
    'a new period starts now (%s): the year is due now, the next one in a year',
    async (plan) => {
      const period = arrange(shared.subscriptionId, { mode: 'classic' });
      const year = plan === 'cheapYear' ? 24_000 : 48_000;
      const said = await ask(shared, plans[plan]);
      expect(said.dueNow).toEqual(eur(year - rest(3000, said.prorationDate, period)));
      expect(said).not.toHaveProperty('credit');
      expect(said.next).toMatchObject(eur(year));
      const late = Date.parse(said.next.at) / 1000 - (said.prorationDate + YEAR);
      expect(late).toBeGreaterThanOrEqual(0);
      expect(late).toBeLessThan(60);
    },
  );

  it.each(['classic', 'flexible'] as const)(
    'Stripe then invoices what was said, once (%s)',
    async (mode) => {
      const ws = await workspace();
      arrange(ws.subscriptionId, { mode });
      const terms = { planKey: plans.cheapYear, seats: 2 };
      const said = await ask(ws, plans.cheapYear);
      const before = done(ws);
      const { prorationDate, dueNow } = said;
      const res = await ws.call('billing.change', { ...terms, prorationDate, dueNow });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(done(ws)).toEqual({
        ...before,
        updates: before.updates + 1,
        invoices: before.invoices + 1,
      });
      expect(lastInvoice(ws).total).toBe(dueNow.amount);
    },
  );

  // Also the year that is cheaper than twelve months: it is not used before it is paid.
  it.each(['cheapYear', 'dearYear'] as const)(
    'the billing date stays (flexible billing mode, %s): the rest of the year is due now',
    async (plan) => {
      const period = arrange(shared.subscriptionId);
      const amount = plan === 'cheapYear' ? 24_000 : 48_000;
      const said = await ask(shared, plans[plan]);
      const year = { start: period.start, end: period.start + YEAR };
      const at = said.prorationDate;
      expect(said.dueNow).toEqual(eur(rest(amount, at, year) - rest(3000, at, period)));
      expect(said.next).toEqual({ ...eur(amount), at: iso(year.end) });
    },
  );
});

describe('year to month', () => {
  it('a new period starts now: the unused half year is a credit, not a charge', async () => {
    const period = arrange(shared.subscriptionId, { mode: 'classic', plan: plans.cheapYear });
    const said = await ask(shared, plans.month);
    const credit = rest(24_000, said.prorationDate, period) - 3000;
    expect(said.dueNow).toEqual(eur(0));
    expect(said.credit).toEqual(eur(credit));
    // The month of 30.00 is paid by the credit.
    expect(said.next.amount).toBe(0);
    const late = Date.parse(said.next.at) / 1000 - (said.prorationDate + MONTH);
    expect(late).toBeGreaterThanOrEqual(0);
    expect(late).toBeLessThan(60);
  });

  it.each([
    { from: 'cheapYear', to: 'month', year: 24_000, price: 3000 },
    { from: 'dearYear', to: 'cheap', year: 48_000, price: 2000 },
  ] as const)(
    'the billing date stays (flexible billing mode): a credit, the next month at its date ($from to $to)',
    async ({ from, to, year, price }) => {
      const period = arrange(shared.subscriptionId, { plan: plans[from] });
      const said = await ask(shared, plans[to]);
      const at = said.prorationDate;
      const start = period.start + Math.floor((at - period.start) / MONTH) * MONTH;
      const month = { start, end: start + MONTH };
      expect(said.dueNow).toEqual(eur(0));
      expect(said.credit).toEqual(eur(rest(year, at, period) - rest(price, at, month)));
      expect(said.next).toEqual({ ...eur(0), at: iso(month.end) });
      // Paid by the credit: a 0 that is not the end.
      expect(said).not.toHaveProperty('ends');
    },
  );
});

describe('the same interval', () => {
  it('more seats: the difference for the rest of the period now, the whole price next', async () => {
    const period = arrange(shared.subscriptionId);
    const said = await ask(shared, plans.month, 5);
    const at = said.prorationDate;
    expect(said.dueNow).toEqual(eur(rest(7500, at, period) - rest(3000, at, period)));
    expect(said).not.toHaveProperty('credit');
    expect(said).not.toHaveProperty('openInvoice');
    expect(said.next).toEqual({ ...eur(7500), at: iso(period.end) });
  });

  it('fewer seats: nothing now, the credit named and taken off the next invoice', async () => {
    const ws = await workspace();
    const period = arrange(ws.subscriptionId);
    rig.mock.state.subscriptions.get(ws.subscriptionId).items.data[0].quantity = 5;
    const said = await ask(ws, plans.month, 3);
    const at = said.prorationDate;
    const credit = rest(7500, at, period) - rest(4500, at, period);
    expect(said.dueNow).toEqual(eur(0));
    expect(said.credit).toEqual(eur(credit));
    expect(said.next).toEqual({ ...eur(4500 - credit), at: iso(period.end) });
  });

  it('a dearer plan: the difference now, the new price next', async () => {
    const period = arrange(shared.subscriptionId);
    const said = await ask(shared, plans.dear);
    const at = said.prorationDate;
    expect(said.dueNow).toEqual(eur(rest(6000, at, period) - rest(3000, at, period)));
    expect(said.next).toEqual({ ...eur(6000), at: iso(period.end) });
  });

  it('a cheaper plan: nothing now, the credit off the next invoice', async () => {
    const period = arrange(shared.subscriptionId);
    const said = await ask(shared, plans.cheap);
    const at = said.prorationDate;
    const credit = rest(3000, at, period) - rest(2000, at, period);
    expect(said.dueNow).toEqual(eur(0));
    expect(said.credit).toEqual(eur(credit));
    expect(said.next).toEqual({ ...eur(2000 - credit), at: iso(period.end) });
  });

  it('while past due: the same amounts; the open invoice is said to be owed besides', async () => {
    const period = arrange(shared.subscriptionId, { status: 'past_due' });
    const said = await ask(shared, plans.dear);
    const at = said.prorationDate;
    expect(said.dueNow).toEqual(eur(rest(6000, at, period) - rest(3000, at, period)));
    expect(said.next).toEqual({ ...eur(6000), at: iso(period.end) });
    expect(said.openInvoice).toBe(true);
  });

  it('set to end: said as the end, with its day', async () => {
    const period = arrange(shared.subscriptionId);
    const sub = rig.mock.state.subscriptions.get(shared.subscriptionId);
    // The stand-in would still name a next period, so Stripe's answer without one is given here.
    sub.cancel_at_period_end = true;
    const spy = vi.spyOn(stripeClient().invoices, 'createPreview');
    const now = preview([line(500, NOW, { proration: true })]);
    spy.mockResolvedValue(now as never);
    const said = await ask(shared, plans.dear);
    spy.mockRestore();
    sub.cancel_at_period_end = false;
    expect(said.dueNow).toEqual(eur(500));
    expect(said.ends).toBe(true);
    expect(said.next).toEqual({ ...eur(0), at: iso(period.end) });
  });

  it.each(['flexible', 'classic'] as const)(
    'a credit that still waits is said once, on the invoice Stripe takes it to (%s)',
    async (mode) => {
      const period = arrange(shared.subscriptionId, { mode });
      const waiting = {
        ...line(-700, period.start + 1, { proration: true }),
        id: 'il_waiting',
      };
      rig.mock.state.pending.set(shared.subscriptionId, [waiting]);
      const said = await ask(shared, plans.dear);
      const at = said.prorationDate;
      const change = rest(6000, at, period) - rest(3000, at, period);
      expect(said.dueNow).toEqual(eur(mode === 'flexible' ? change - 700 : change));
      expect(said.next.amount).toBe(mode === 'flexible' ? 6000 : 5300);
    },
  );

  it('reads every line of a long preview', async () => {
    const period = arrange(shared.subscriptionId);
    const waiting = Array.from({ length: 12 }, (_, i) => ({
      ...line(-10, period.start + 1, { proration: true }),
      id: `il_waiting_${i}`,
    }));
    rig.mock.state.pending.set(shared.subscriptionId, waiting);
    const said = await ask(shared, plans.dear);
    const at = said.prorationDate;
    expect(said.dueNow).toEqual(eur(rest(6000, at, period) - rest(3000, at, period) - 120));
    expect(said.next.amount).toBe(6000);
  });
});

describe('a change in a trial', () => {
  it.each(['dear', 'cheap', 'dearYear', 'cheapYear'] as const)(
    'to %s: nothing now, the first whole price when the trial ends',
    async (plan) => {
      const period = arrange(shared.subscriptionId, { status: 'trialing' });
      const said = await ask(shared, plans[plan]);
      expect(said.dueNow).toEqual(eur(0));
      expect(said).not.toHaveProperty('credit');
      const price = { dear: 6000, cheap: 2000, dearYear: 48_000, cheapYear: 24_000 }[plan];
      expect(said.next).toEqual({ ...eur(price), at: iso(period.end) });
    },
  );
});

describe('previews in the words of Stripe', () => {
  const input = {
    customerId: 'cus_1',
    subscriptionId: 'sub_1',
    itemId: 'si_1',
    priceId: 'price_new',
    quantity: 1,
    prorationDate: NOW,
  };

  it('tax that is not in the price is not in the amounts; a discount is', async () => {
    const lines = [
      line(-1000, NOW, { proration: true, tax: -250 }),
      line(12_000, NOW + 2, { end: NOW + 2 + YEAR, discount: 2000, tax: 2500 }),
    ];
    const year = preview(lines);
    expect(year.total).toBe(11_250);
    const said = await previewChange(input, answers(year));
    expect(said.dueNow).toEqual(eur(9000));
    // The next year without the discount: it may be for one invoice only.
    expect(said.next).toEqual({ ...eur(12_000), at: NOW + 2 + YEAR });
  });

  const price = (unit_amount: number, interval = 'month') => ({
    id: `price_${unit_amount}`,
    unit_amount,
    recurring: { interval, interval_count: 1 },
  });
  /** From 10.00 a month to `after` a month; `fields` are the subscription's own. */
  const change = (
    after: number,
    fields: Record<string, unknown> = {},
    { interval = 'month', end = NOW + 1000 } = {},
  ) =>
    ({
      current: {
        subscription: { id: 'sub_1', status: 'active', ...fields },
        item: { id: 'si_1', price: price(1000), quantity: 1, current_period_end: end },
        customerId: 'cus_1',
      },
      price: price(after, interval),
      seats: 1,
    }) as unknown as CheckedChange;

  it('asks for what the change will send: the same behaviour, the same second', async () => {
    const next = line(500, NOW + 1000);
    const more = answers(preview([line(5, NOW, { proration: true })]), preview([next]));
    await previewPlanChange(change(2000), NOW - 60, more);
    const less = answers(preview([next]));
    await previewPlanChange(change(500), NOW - 60, less);
    const first = [more, less].map(({ asked }) => asked[0]?.subscription_details);
    expect(first).toMatchObject([
      { proration_behavior: 'always_invoice', proration_date: NOW - 60 },
      { proration_behavior: 'create_prorations', proration_date: NOW - 60 },
    ]);

    // Without a line there is no amount, and no 0 either.
    const refusal = { refusal: { path: 'subscription', code: 'preview_unavailable' } };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const after of [2000, 500]) {
      await expect(
        previewPlanChange(change(after), undefined, answers(preview([]))),
      ).rejects.toMatchObject(refusal);
    }
    vi.restoreAllMocks();
  });

  it('in the last minutes of a period or a trial, the next period is not due now', async () => {
    const end = NOW + 60;
    const bit = line(5, NOW, { proration: true });
    const period = preview([bit, line(2000, end)]);
    const more = await previewPlanChange(
      change(2000, {}, { end }),
      NOW,
      answers(preview([bit]), period),
    );
    expect(more.dueNow).toEqual(eur(5));
    expect(more.next).toEqual({ ...eur(2000), at: end });

    const year = preview([line(12_000, end, { end: end + YEAR })]);
    const trial = await previewPlanChange(
      change(12_000, { status: 'trialing' }, { interval: 'year', end }),
      NOW,
      answers(preview([]), year),
    );
    expect(trial.dueNow).toEqual(eur(0));
    expect(trial.next).toEqual({ ...eur(12_000), at: end });
  });

  it('a preview that cannot be read to its end, or in a currency Stripe does not list, is refused', async () => {
    const refusal = { refusal: { path: 'subscription', code: 'preview_unavailable' } };
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const unlisted = answers(preview([line(5, NOW + 1000)], { currency: 'lyd' }));
    await expect(previewPlanChange(change(500), NOW, unlisted)).rejects.toMatchObject(refusal);
    const lines = { data: [], has_more: true };
    const long = answers(preview([], { lines }));
    const all = Array.from({ length: 1000 }, () => line(1, NOW + 1000));
    Object.assign(long.stripe.invoices, {
      listLineItems: () => ({ autoPagingToArray: async () => all }),
    });
    await expect(previewPlanChange(change(500), NOW, long)).rejects.toMatchObject(refusal);
    quiet.mockRestore();
  });

  it('a separate item staff put on the next invoice does not make the change due now', async () => {
    const fee = line(900, NOW - 50, { end: NOW - 50 });
    fee.parent = {
      type: 'invoice_item_details',
      invoice_item_details: { invoice_item: 'ii_2', proration: false, subscription: 'sub_1' },
      subscription_item_details: null,
    };
    const less = answers(
      preview([fee, line(-300, NOW, { proration: true }), line(2000, NOW + 1000)]),
    );
    const said = await previewChange(
      { ...input, periodEnd: NOW + 1000, prorationBehavior: 'create_prorations' },
      less,
    );
    expect(said.dueNow).toEqual(eur(0));
    expect(said.next).toEqual({ ...eur(2600), at: NOW + 1000 });
  });

  // Stripe's two ways to say it: the portal sets the one in classic, the other in flexible mode.
  it.each([
    { cancel_at_period_end: true, cancel_at: null },
    { cancel_at_period_end: false, cancel_at: NOW + 1000 },
  ])('a subscription set to end: the change is due now, nothing after it (%o)', async (fields) => {
    const now = preview([
      line(-500, NOW, { proration: true }),
      line(1000, NOW, { proration: true }),
    ]);
    const said = await previewPlanChange(change(2000, fields), NOW, answers(now, now));
    expect(said.dueNow).toEqual(eur(500));
    expect(said).not.toHaveProperty('credit');
    expect(said.next).toEqual({ ...eur(0), at: NOW + 1000 });
    expect(said.ends).toBe(true);
  });

  it('a decrease of a subscription set to end: nothing now, and the day it ends', async () => {
    const left = preview([line(-300, NOW, { proration: true })], { period_end: NOW + 5 });
    const fields = { cancel_at_period_end: true };
    const said = await previewPlanChange(change(500, fields), NOW, answers(left));
    expect(said.dueNow).toEqual(eur(0));
    expect(said.credit).toEqual(eur(300));
    expect(said.next).toEqual({ ...eur(0), at: NOW + 1000 });
    expect(said.ends).toBe(true);
  });

  it('a subscription set to end that starts a new period: that period is its last', async () => {
    const year = preview([
      line(-500, NOW, { proration: true }),
      line(12_000, NOW, { end: NOW + YEAR }),
    ]);
    const said = await previewChange({ ...input, endsAt: NOW + 1000 }, answers(year));
    expect(said.dueNow).toEqual(eur(11_500));
    expect(said.next).toEqual({ ...eur(0), at: NOW + YEAR });
    expect(said.ends).toBe(true);
    // It ends only after the next period: that one is still charged.
    const later = await previewChange({ ...input, endsAt: NOW + 2 * YEAR }, answers(year));
    expect(later.next).toEqual({ ...eur(12_000), at: NOW + YEAR });
    expect(later).not.toHaveProperty('ends');
  });

  it('no line, or none for the next invoice: no amount is made up', async () => {
    await expect(previewChange(input, answers(preview([])))).rejects.toThrow(ChangePreviewError);
    const now = preview([line(500, NOW, { proration: true })]);
    await expect(previewChange(input, answers(now, now))).rejects.toThrow(ChangePreviewError);
  });
});

describe('billing.change with the amount the customer saw', () => {
  const terms = () => ({ planKey: plans.dear, seats: 2 });

  it('a preview Stripe refuses is preview_unavailable, and nothing is sent', async () => {
    arrange(shared.subscriptionId);
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { errors, invoices } = stripeClient();
    const answer = vi.spyOn(invoices, 'createPreview').mockRejectedValue(
      new errors.StripeInvalidRequestError({
        type: 'invalid_request_error',
        message: 'This subscription has no upcoming invoice.',
      }),
    );
    const before = done(shared);
    const refused = await shared.call('billing.preview', terms());
    const prorationDate = Math.floor(Date.now() / 1000);
    const change = await shared.call('billing.change', {
      ...terms(),
      prorationDate,
      dueNow: eur(0),
    });
    expect(answer).toHaveBeenCalledTimes(2);
    answer.mockRestore();
    quiet.mockRestore();
    for (const res of [refused, change]) {
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'subscription', code: 'preview_unavailable' }]);
    }
    expect(done(shared)).toEqual(before);
  });

  it('a plan in another currency is plan_not_available, and Stripe is asked for nothing', async () => {
    arrange(shared.subscriptionId);
    const { invoices, subscriptions } = stripeClient();
    const asked = vi.spyOn(invoices, 'createPreview');
    const sent = vi.spyOn(subscriptions, 'update');
    const dollar = { planKey: plans.dollar, seats: 2 };
    const prorationDate = Math.floor(Date.now() / 1000);
    const before = done(shared);
    const answers = [
      await shared.call('billing.preview', dollar),
      // With and without the amount the customer saw: an older client sends none.
      await shared.call('billing.change', { ...dollar, prorationDate, dueNow: eur(0) }),
      await shared.call('billing.change', { ...dollar, prorationDate }),
    ];
    const calls = [asked.mock.calls.length, sent.mock.calls.length];
    asked.mockRestore();
    sent.mockRestore();
    for (const res of answers) {
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'planKey', code: 'plan_not_available' }]);
    }
    expect(calls).toEqual([0, 0]);
    expect(done(shared)).toEqual(before);
  });

  it('the same currency in other letter case is the same currency', async () => {
    const ws = await workspace();
    const { subscriptions } = stripeClient();
    const { customer } = rig.mock.state.subscriptions.get(ws.subscriptionId);
    const listed = structuredClone({ data: (await subscriptions.list({ customer })).data });
    for (const sub of listed.data) {
      for (const item of sub.items.data) item.price.currency = 'EUR';
    }
    const spy = vi.spyOn(subscriptions, 'list').mockResolvedValue(listed as never);
    const { dueNow, prorationDate } = await ask(ws, plans.dear);
    const res = await ws.call('billing.change', { ...terms(), prorationDate, dueNow });
    const offered = await ws.call('billing.plans');
    spy.mockRestore();
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(await planKeyOf(ws.tenantId)).toBe(plans.dear);
    const listedPlans = (offered.data as { plans: { key: string }[] }).plans;
    expect(listedPlans.find((plan) => plan.key === plans.dear)).not.toHaveProperty('otherCurrency');
  });

  it('sends Stripe what the preview asked, word for word', async () => {
    const ws = await workspace();
    const { invoices, subscriptions } = stripeClient();
    const asked = vi.spyOn(invoices, 'createPreview');
    const sent = vi.spyOn(subscriptions, 'update');
    for (const [from, to, seats, behavior] of [
      [plans.month, plans.dear, 2, 'always_invoice'],
      [plans.month, plans.cheap, 2, 'create_prorations'],
      [plans.month, plans.cheapYear, 3, 'always_invoice'],
      [plans.dearYear, plans.cheap, 2, 'always_invoice'],
    ] as const) {
      arrange(ws.subscriptionId, { plan: from });
      asked.mockClear();
      sent.mockClear();
      const { dueNow, prorationDate } = await ask(ws, to, seats);
      const shown = asked.mock.calls[0]?.[0];
      asked.mockClear();
      const res = await ws.call('billing.change', { planKey: to, seats, prorationDate, dueNow });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const again = asked.mock.calls[0]?.[0];
      expect(sent).toHaveBeenCalledTimes(1);
      const [subscription, terms] = sent.mock.calls[0] ?? [];
      expect(terms).toMatchObject({ proration_behavior: behavior, proration_date: prorationDate });
      for (const preview of [shown, again]) {
        expect(preview?.subscription).toBe(subscription);
        expect(preview?.subscription_details).toEqual(terms);
      }
    }
    asked.mockRestore();
    sent.mockRestore();
  });

  it('another amount than the one seen is amount_changed, and nothing is sent', async () => {
    const ws = await workspace();
    const { dueNow, prorationDate } = await ask(ws, plans.dear);
    const before = done(ws);
    const refused = async (seen: Amount) => {
      const res = await ws.call('billing.change', { ...terms(), prorationDate, dueNow: seen });
      expect(res.status).toBe(422);
      expect(issuesOf(res.data)).toEqual([{ path: 'dueNow', code: 'amount_changed' }]);
    };
    await refused({ amount: dueNow.amount, currency: 'usd' });
    // Meanwhile a seat was added elsewhere, so the same terms cost less now.
    rig.mock.state.subscriptions.get(ws.subscriptionId).items.data[0].quantity = 3;
    await refused(dueNow);
    expect(done(ws)).toEqual(before);
    expect(await planKeyOf(ws.tenantId)).toBe('standard');
    // An older client sends no amount: the change is made, as before.
    const old = await ws.call('billing.change', { ...terms(), prorationDate });
    expect(old.status, JSON.stringify(old.data)).toBe(200);
  });

  it('a currency in capitals is the same currency', async () => {
    const ws = await workspace();
    const { dueNow, prorationDate } = await ask(ws, plans.dear);
    const seen = { ...dueNow, currency: 'EUR' };
    const res = await ws.call('billing.change', { ...terms(), prorationDate, dueNow: seen });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  });

  it('the same amount is one change; sent again, it is none', async () => {
    const ws = await workspace();
    const { dueNow, prorationDate } = await ask(ws, plans.dear);
    expect(dueNow.amount).toBeGreaterThan(0);
    const before = done(ws);
    const input = { ...terms(), prorationDate, dueNow };
    const res = await ws.call('billing.change', input);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const after = { ...before, updates: before.updates + 1, invoices: before.invoices + 1 };
    expect(done(ws)).toEqual(after);
    expect(lastInvoice(ws).amount_due).toBe(dueNow.amount);
    expect(await planKeyOf(ws.tenantId)).toBe(plans.dear);

    const again = await ws.call('billing.change', input);
    expect(issuesOf(again.data)).toEqual([{ path: 'dueNow', code: 'amount_changed' }]);
    expect(done(ws)).toEqual(after);
  });
});

describe('billing.plans', () => {
  it('marks a plan in another currency than the subscription, and no other', async () => {
    const marks = async () => {
      const res = await shared.call('billing.plans');
      expect(res.status).toBe(200);
      const listed = (res.data as { plans: { key: string; otherCurrency?: boolean }[] }).plans;
      return [plans.dollar, plans.dear].map(
        (key) => listed.find((plan) => plan.key === key)?.otherCurrency,
      );
    };
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const said = await marks();
    // Stripe does not answer: the plans are listed without the mark.
    const { errors, subscriptions } = stripeClient();
    const spy = vi
      .spyOn(subscriptions, 'list')
      .mockRejectedValue(new errors.StripeConnectionError({ type: 'api_error', message: 'down' }));
    const down = await marks();
    spy.mockRestore();
    quiet.mockRestore();
    expect(said).toEqual([true, undefined]);
    expect(down).toEqual([undefined, undefined]);
  });

  it('gives prices in the units of @erp/money, and none it cannot say, which is logged', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await shared.call('billing.plans');
    const words = logged.mock.calls.flat().map(String);
    logged.mockRestore();
    const listed = (res.data as { plans: { key: string; price: unknown }[] }).plans;
    const priceIn = (key: string) => listed.find((plan) => plan.key === key)?.price;
    expect(priceIn(plans.forint)).toEqual({
      unitAmount: 2991,
      currency: 'huf',
      interval: 'month',
      tax: 'unspecified',
    });
    expect(priceIn(plans.dearYear)).toEqual({
      unitAmount: 24_000,
      currency: 'eur',
      interval: 'year',
      tax: 'unspecified',
    });
    // 5.000 KWD: thousandths at Stripe and here.
    expect(priceIn(plans.dinar)).toEqual({
      unitAmount: 5000,
      currency: 'kwd',
      interval: 'month',
      tax: 'unspecified',
    });
    expect(priceIn(plans.unlisted)).toBeNull();
    const told = words.filter((text) => text.includes(plans.unlisted));
    expect(told).toHaveLength(1);
    expect(told[0]).toContain('LYD');
  });
});
