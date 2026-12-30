/** One try to charge, and a failure that is no debt (Q41.517, contract section 6). */
import { platformApi } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { attemptCharge } from '../../../src/advertising/funds/attempt.ts';
import type { FundingRow } from '../../../src/advertising/funds/book.ts';
import {
  type ChargeErrorCode,
  type ChargePurpose,
  chargeOf,
} from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps } from '../../../src/advertising/funds/deps.ts';
import { chargeErrorOf, nextTry } from '../../../src/advertising/funds/failure.ts';
import { markVoid, settleVoid } from '../../../src/advertising/funds/invoice.ts';
import fundsTexts from '../../../src/advertising/funds/locales/en.json' with { type: 'json' };
import { syncInvoice } from '../../../src/advertising/funds/sync.ts';
import notificationTexts from '../../../src/notifications/locales/en.json' with { type: 'json' };
import {
  agreedTenant,
  Crash,
  change,
  chargesOf,
  claim,
  countingAccount,
  crashAt,
  dueCharge,
  eventsOf,
  type FundsRig,
  type FundsTenant,
  type FundsTenantOptions,
  fund,
  fundsRig,
  invoicesAt,
  ledgerRows,
  messagesOf,
  overdueSince,
  START,
  SWEDEN,
  setCustomer,
  whileAt,
  withCall,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let rig: FundsRig;
beforeAll(async () => {
  rig = await fundsRig();
});
afterEach(() => rig.setClock(START));
afterAll(async () => {
  await rig.close();
});

const HOUR = 3_600;
const DAY = 24 * HOUR;
const after = (seconds: number) => new Date(START.getTime() + seconds * 1000);
const ASKED = { asked: true };

const rowOf = ({ db }: FundsTenant, id: string) => db.read((tx) => chargeOf(tx, id));
const attempt = ({ db }: FundsTenant, id: string, opts = {}, deps: FundsDeps = rig.deps()) =>
  attemptCharge(db, id, deps, opts);
const nextPayment = ({ customer }: FundsTenant, how: unknown) =>
  rig.control(`/mock/customers/${customer}/next-payment`, how);
const decline = (tenant: FundsTenant) => nextPayment(tenant, { fail: 'card_declined' });
const depsWith = (
  path: `${string}.${string}`,
  around: Parameters<typeof withCall>[2],
): FundsDeps => ({ ...rig.deps(), stripe: withCall(rig.stripe, path, around) });
const paymentsOf = async ({ customer }: FundsTenant) =>
  (await invoicesAt(rig.stripe, customer)).map(({ status, payments }) => [status, payments]);

async function due(options: FundsTenantOptions = {}, more: Parameters<typeof dueCharge>[2] = {}) {
  const tenant = await agreedTenant(rig, options);
  return { tenant, id: (await dueCharge(tenant, rig.now(), more)).id };
}
const failedWith = (chargeId: string, code: ChargeErrorCode) => ({
  topic: 'advertising.funds.failed',
  payload: { chargeId, code },
});
const received = (chargeId: string, purpose: ChargePurpose = 'first') => ({
  topic: 'advertising.funds.received',
  payload: { chargeId, purpose },
});

describe('attempt: a workspace that is not open', () => {
  it.each([
    ['restricted', 20],
    ['shut', 400],
  ])(
    '%s: nothing is claimed, made or charged, asked by the plan or a person',
    async (stage, days) => {
      const { tenant, id } = await due();
      const before = await rowOf(tenant, id);
      expect(await overdueSince(tenant, days)).toBe(stage);
      const waits = { state: 'draft', code: null, paymentUrl: null };
      expect(await attempt(tenant, id)).toEqual(waits);
      expect(await attempt(tenant, id, { asked: true })).toEqual(waits);
      expect(await rowOf(tenant, id)).toEqual(before);
      expect(await paymentsOf(tenant)).toEqual([]);
      // In order again: the same charge is tried.
      expect(await overdueSince(tenant, null)).toBe('ok');
      expect(await attempt(tenant, id)).toMatchObject({ state: 'paid' });
      expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
    },
  );

  it('closed: neither', async () => {
    const { tenant, id } = await due();
    await withConn('migrator', 'platform', (c) =>
      c.query(`update platform.tenants set status = 'closed' where id = $1::uuid`, [
        tenant.tenantId,
      ]),
    );
    expect(await attempt(tenant, id, { asked: true })).toMatchObject({ state: 'draft' });
    expect(await paymentsOf(tenant)).toEqual([]);
  });

  it('asks once for a try, not when the caller has asked, and not when nothing would be tried', async () => {
    const { tenant, id } = await due();
    const first = countingAccount(rig.deps());
    await fund(tenant.db, { renew: false });
    await attempt(tenant, id, {}, first.deps);
    expect(first.asked).toEqual({ runtime: 0, billing: 0 });
    await fund(tenant.db, { renew: true });
    await attempt(tenant, id, {}, first.deps);
    expect(first.asked).toEqual({ runtime: 1, billing: 1 });

    const other = await due();
    const told = countingAccount(rig.deps());
    await attempt(other.tenant, other.id, { isOpen: true }, told.deps);
    expect(await rowOf(other.tenant, other.id)).toMatchObject({ state: 'paid' });
    expect(told.asked).toEqual({ runtime: 0, billing: 0 });
  });
});

describe('attempt: paid', () => {
  it('claims, pays once, books, and answers paid', async () => {
    const { tenant, id } = await due();
    const points: string[] = [];
    const deps = rig.deps((point) => {
      points.push(point);
    });
    const paid = { state: 'paid', code: null, paymentUrl: null };
    expect(await attempt(tenant, id, {}, deps)).toEqual(paid);
    expect(points[0]).toBe('claimed');
    expect(points.at(-1)).toBe('paid');
    expect(await rowOf(tenant, id)).toMatchObject({
      state: 'paid',
      tries: 1,
      leaseUntil: null,
      nextAt: null,
      errorCode: null,
      taxMinor: 28_750,
    });
    // A repeat, also one a person asks for, only answers.
    expect(await attempt(tenant, id)).toEqual(paid);
    expect(await attempt(tenant, id, ASKED)).toEqual(paid);
    expect((await rowOf(tenant, id)).tries).toBe(1);
    expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
    expect(await ledgerRows(tenant.db)).toHaveLength(1);
    expect(await eventsOf(tenant.tenantId)).toEqual([received(id)]);
    expect(await messagesOf(tenant.db)).toEqual([]);
  });

  it.each(['claimed', 'finalized', 'paid'] as const)(
    'the process dies at %s: the job goes on when the lease has run out',
    async (point) => {
      const { tenant, id } = await due();
      await expect(attempt(tenant, id, {}, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
      expect((await attempt(tenant, id)).state).not.toBe('paid');
      await rig.advance(601);
      expect((await attempt(tenant, id)).state).toBe('paid');
      expect((await rowOf(tenant, id)).tries).toBe(2);
      expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
      expect(await eventsOf(tenant.tenantId)).toEqual([received(id)]);
    },
  );
});

/** How each failure is brought about, and what it leaves. `next`: seconds after the charge was made. */
const FAILURES: {
  code: ChargeErrorCode;
  options?: FundsTenantOptions;
  before?: (tenant: FundsTenant) => Promise<unknown>;
  deps?: () => FundsDeps;
  state: 'open' | 'failed';
  next: number | null;
  kind: 'payment_failed' | 'action_needed';
  page: 'invoice' | 'portal' | null;
  invoice: string[];
}[] = [
  {
    code: 'card_declined',
    before: decline,
    state: 'failed',
    next: DAY,
    kind: 'payment_failed',
    page: 'invoice',
    invoice: ['open'],
  },
  {
    code: 'action_needed',
    before: (tenant) => nextPayment(tenant, { confirm: true }),
    state: 'failed',
    next: null,
    kind: 'action_needed',
    page: 'invoice',
    invoice: ['open'],
  },
  {
    code: 'no_card',
    options: { card: 'none' },
    state: 'open',
    next: DAY,
    kind: 'action_needed',
    page: 'invoice',
    invoice: ['open'],
  },
  {
    code: 'tax_location',
    options: { address: null },
    state: 'failed',
    next: DAY,
    kind: 'action_needed',
    page: 'portal',
    invoice: ['draft'],
  },
  {
    code: 'stripe',
    deps: () =>
      depsWith('invoices.create', async () => {
        throw new rig.stripe.errors.StripeConnectionError({
          type: 'api_error',
          message: 'no answer',
        });
      }),
    state: 'failed',
    next: DAY,
    kind: 'payment_failed',
    page: null,
    invoice: [],
  },
];

describe('attempt: each failure', () => {
  it.each(FAILURES)('$code', async (f) => {
    const { tenant, id } = await due(f.options);
    await f.before?.(tenant);
    const answer = await attempt(tenant, id, {}, f.deps?.());
    expect(answer).toMatchObject({ state: f.state, code: f.code });
    const row = await rowOf(tenant, id);
    expect(row).toMatchObject({
      state: f.state,
      errorCode: f.code,
      nextAt: f.next === null ? null : after(f.next),
      leaseUntil: null,
      tries: 1,
    });
    if (f.page === 'invoice') {
      const invoice = await rig.stripe.invoices.retrieve(row.stripeInvoiceId as string);
      expect(answer.paymentUrl).toBe(invoice.hosted_invoice_url);
    } else if (f.page === 'portal') {
      expect(answer.paymentUrl).toMatch(/^http/);
      // A page that lives for minutes is made anew each time and never stored.
      expect(row.paymentUrl).toBeNull();
    } else expect(answer.paymentUrl).toBeNull();
    expect((await invoicesAt(rig.stripe, tenant.customer)).map((i) => i.status)).toEqual(f.invoice);

    const events = await eventsOf(tenant.tenantId);
    expect(events).toEqual([failedWith(id, f.code)]);
    const messages = await messagesOf(tenant.db);
    expect(messages).toMatchObject([
      {
        kind: `advertising.funds.${f.kind}`,
        userId: tenant.userId,
        subject: { chargeId: id, code: f.code },
        key: `ads-funds:${f.kind}:${id}:1`,
      },
    ]);
    expect(JSON.stringify(messages)).not.toMatch(/http/);
    expect(await ledgerRows(tenant.db)).toEqual([]);

    // Called again before the plan: nothing is tried, written or told.
    await rig.advance(HOUR);
    expect(await attempt(tenant, id)).toMatchObject({ state: f.state, code: f.code });
    expect(await rowOf(tenant, id)).toEqual(row);
    expect(await eventsOf(tenant.tenantId)).toEqual(events);
    expect(await messagesOf(tenant.db)).toEqual(messages);
  });

  it('every failed try tells once, and the next one is paid', async () => {
    const { tenant, id } = await due();
    await decline(tenant);
    await attempt(tenant, id);
    await rig.advance(DAY);
    await decline(tenant);
    await attempt(tenant, id);
    expect((await rowOf(tenant, id)).nextAt).toEqual(after(3 * DAY));
    expect((await messagesOf(tenant.db)).map((m) => m.key)).toEqual(
      [1, 2].map((tries) => `ads-funds:payment_failed:${id}:${tries}`),
    );
    await rig.advance(2 * DAY);
    expect(await attempt(tenant, id)).toEqual({ state: 'paid', code: null, paymentUrl: null });
    expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
  });

  it('the bank asked: no try by itself, also not after a try a person asked for met trouble', async () => {
    const { tenant, id } = await due();
    await nextPayment(tenant, { confirm: true });
    await attempt(tenant, id);
    let pays = 0;
    const down = depsWith('invoices.pay', async () => {
      pays += 1;
      throw new rig.stripe.errors.StripeAPIError({ type: 'api_error', message: 'down' });
    });
    for (let i = 0; i < 2; i += 1) {
      expect(await attempt(tenant, id, ASKED, down)).toMatchObject({ code: 'stripe' });
      expect((await rowOf(tenant, id)).nextAt).toBeNull();
    }
    expect(pays).toBe(2);
    await rig.advance(4 * DAY);
    const row = await rowOf(tenant, id);
    await attempt(tenant, id);
    expect(await rowOf(tenant, id)).toEqual(row);
    // The customer confirms on the page.
    await rig.control(`/mock/invoices/${row.stripeInvoiceId}/pay`);
    expect((await attempt(tenant, id, ASKED)).state).toBe('paid');
    expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
  });

  it.each<[string, unknown, 'dies' | 'no answer']>([
    ['the process dies', { confirm: true }, 'dies'],
    ['the process dies', { fail: 'authentication_required' }, 'dies'],
    [
      'the process dies',
      { fail: 'card_declined', decline_code: 'authentication_required' },
      'dies',
    ],
    ['the answer is lost', { confirm: true }, 'no answer'],
  ])(
    'the bank asked and %s before that is stored: not asked again (%j)',
    async (_what, how, end) => {
      const { tenant, id } = await due();
      await nextPayment(tenant, how);
      let pays = 0;
      const lost = depsWith('invoices.pay', async (call, args) => {
        pays += 1;
        await call(...args).catch(() => {});
        if (end === 'dies') throw new Crash('paid');
        throw new rig.stripe.errors.StripeConnectionError({ type: 'api_error', message: 'lost' });
      });
      if (end === 'dies') await expect(attempt(tenant, id, {}, lost)).rejects.toThrow(Crash);
      else expect(await attempt(tenant, id, {}, lost)).toMatchObject({ code: 'stripe' });
      await rig.advance(DAY);
      const told = await messagesOf(tenant.db);
      const answer = await attempt(tenant, id, {}, lost);
      expect(answer).toMatchObject({ state: 'failed', code: 'action_needed' });
      expect(answer.paymentUrl).toMatch(/^http/);
      expect(pays).toBe(1);
      expect(await rowOf(tenant, id)).toMatchObject({ nextAt: null, leaseUntil: null, tries: 2 });
      expect((await eventsOf(tenant.tenantId)).at(-1)).toEqual(failedWith(id, 'action_needed'));
      expect((await messagesOf(tenant.db)).slice(told.length).map(({ key }) => key)).toEqual([
        `ads-funds:action_needed:${id}:2`,
      ]);
      // A person may ask: then the card is tried.
      await attempt(tenant, id, ASKED, lost).catch(() => {});
      expect(pays).toBe(2);
    },
  );

  it('a decline that was not stored is tried again by the plan', async () => {
    const { tenant, id } = await due();
    await decline(tenant);
    const deps = depsWith('invoices.pay', async (call, args) => {
      await call(...args).catch(() => {});
      throw new Crash('paid');
    });
    await expect(attempt(tenant, id, {}, deps)).rejects.toThrow(Crash);
    await rig.advance(601);
    expect((await attempt(tenant, id)).state).toBe('paid');
  });

  it('Stripe gave no answer but took the payment: paid, and no failure is told', async () => {
    const { tenant, id } = await due();
    const deps = depsWith('invoices.pay', async (call, args) => {
      await call(...args);
      throw new rig.stripe.errors.StripeAPIError({ type: 'api_error', message: 'unknown' });
    });
    expect((await attempt(tenant, id, {}, deps)).state).toBe('paid');
    expect(await eventsOf(tenant.tenantId)).toEqual([received(id)]);
    expect(await messagesOf(tenant.db)).toEqual([]);
  });

  it('paid, but the sync gets no answer: no failure is told, and the next sync books it', async () => {
    const { tenant, id } = await due();
    const deps = depsWith('invoicePayments.list', () => {
      throw new rig.stripe.errors.StripeConnectionError({ type: 'api_error', message: 'gone' });
    });
    expect(await attempt(tenant, id, {}, deps)).toMatchObject({ state: 'open', code: null });
    const { leaseUntil, stripeInvoiceId } = await rowOf(tenant, id);
    expect(leaseUntil).toBeNull();
    expect(await eventsOf(tenant.tenantId)).toEqual([]);
    expect((await syncInvoice(stripeInvoiceId as string, rig.deps())).state).toBe('paid');
    expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
    expect(await messagesOf(tenant.db)).toEqual([]);
  });

  it('a payment Stripe took without the money yet is no failure', async () => {
    const { tenant, id } = await due();
    const deps = depsWith('invoices.pay', () =>
      rowOf(tenant, id).then((row) => rig.stripe.invoices.retrieve(row.stripeInvoiceId as string)),
    );
    expect(await attempt(tenant, id, {}, deps)).toMatchObject({ state: 'open', code: null });
    expect((await rowOf(tenant, id)).leaseUntil).toBeNull();
    expect(await eventsOf(tenant.tenantId)).toEqual([]);
    expect(await messagesOf(tenant.db)).toEqual([]);
  });

  it('a tenant without a customer of its own ends as stripe, before and after the invoice', async () => {
    const { tenant, id } = await due();
    await decline(tenant);
    await attempt(tenant, id);
    await setCustomer(tenant.tenantId, null);
    expect(await attempt(tenant, id, ASKED)).toMatchObject({ state: 'failed', code: 'stripe' });
    const other = await due();
    await setCustomer(other.tenant.tenantId, null);
    expect(await attempt(other.tenant, other.id)).toMatchObject({
      state: 'failed',
      code: 'stripe',
    });
    expect(await paymentsOf(other.tenant)).toEqual([]);
  });

  it('a fault of ours is thrown on and is no failure of the tenant', async () => {
    const { tenant, id } = await due();
    const deps = depsWith('invoices.create', async () => {
      throw new TypeError('a bug');
    });
    await expect(attempt(tenant, id, {}, deps)).rejects.toThrow('a bug');
    expect((await rowOf(tenant, id)).errorCode).toBeNull();
    expect(await eventsOf(tenant.tenantId)).toEqual([]);
  });

  it("Stripe's codes, one by one", () => {
    const { errors } = rig.stripe;
    const card = (code: string, decline_code?: string) =>
      new errors.StripeCardError({ type: 'card_error', message: '', code, decline_code } as never);
    const request = (code?: string, param?: string) =>
      new errors.StripeInvalidRequestError({
        type: 'invalid_request_error',
        message: '',
        code,
        param,
      } as never);
    const cases: [unknown, ChargeErrorCode][] = [
      [card('card_declined', 'insufficient_funds'), 'card_declined'],
      [card('expired_card'), 'card_declined'],
      [card('processing_error'), 'card_declined'],
      [card('invoice_payment_intent_requires_action'), 'action_needed'],
      [request('invoice_payment_intent_requires_action'), 'action_needed'],
      [card('authentication_required'), 'action_needed'],
      [card('card_declined', 'authentication_required'), 'action_needed'],
      [request('customer_tax_location_invalid'), 'tax_location'],
      [request('resource_missing', 'payment_method'), 'no_card'],
      [request('resource_missing', 'invoice'), 'stripe'],
      [request(), 'stripe'],
      [new errors.StripeRateLimitError({ type: 'rate_limit_error', message: '' }), 'stripe'],
      [new errors.StripeConnectionError({ type: 'api_error', message: '' }), 'stripe'],
      [new Error('other'), 'stripe'],
    ];
    expect(cases.map(([error]) => chargeErrorOf(error))).toEqual(cases.map(([, code]) => code));
  });
});

describe('attempt: address corrected', () => {
  it('within 24 hours the next try finalises the same draft and is paid', async () => {
    const { tenant, id } = await due({ address: null });
    expect(await attempt(tenant, id)).toMatchObject({ code: 'tax_location' });
    const { stripeInvoiceId } = await rowOf(tenant, id);
    await rig.advance(2 * HOUR);
    await rig.stripe.customers.update(tenant.customer, { address: SWEDEN });
    expect(await attempt(tenant, id, ASKED)).toEqual({
      state: 'paid',
      code: null,
      paymentUrl: null,
    });
    expect(await rowOf(tenant, id)).toMatchObject({ stripeInvoiceId, tries: 2 });
    expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
  });
});

describe('attempt: plan of tries', () => {
  /** Every date of the plan, from the moment the charge is made. */
  function planOf(purpose: ChargePurpose, made: string, throughMonth: string): string[] {
    const charge = { purpose, createdAt: new Date(made), throughMonth };
    const dates: string[] = [];
    let now = new Date(charge.createdAt.getTime() - 1);
    for (let at = nextTry(charge, now); at; at = nextTry(charge, now)) {
      dates.push(at.toISOString().slice(0, 16));
      now = at;
    }
    return dates;
  }

  it.each(['first', 'raise'] as const)('%s: at once, after one and three days', (purpose) => {
    expect(planOf(purpose, '2026-12-30T15:30:00Z', '2027-01')).toEqual([
      '2026-12-30T15:30',
      '2026-12-31T15:30',
      '2027-01-02T15:30',
    ]);
    expect(planOf(purpose, '2027-02-27T23:00:00Z', '2027-02')).toEqual([
      '2027-02-27T23:00',
      '2027-02-28T23:00',
      '2027-03-02T23:00',
    ]);
    expect(planOf(purpose, '2028-02-27T23:00:00Z', '2028-02').slice(1)).toEqual([
      '2028-02-28T23:00',
      '2028-03-01T23:00',
    ]);
  });

  it.each([
    ['2027-01', ['2026-12-27', '2026-12-29', '2026-12-31', '2027-01-02']],
    ['2027-03', ['2027-02-24', '2027-02-26', '2027-02-28', '2027-03-02']],
    ['2028-03', ['2028-02-25', '2028-02-27', '2028-02-29', '2028-03-02']],
    ['2027-02', ['2027-01-27', '2027-01-29', '2027-01-31', '2027-02-02']],
  ])('renewal for %s: 5, 3 and 1 day before the month, and its second day', (month, days) => {
    const made = `${days[0]}T00:00:00Z`;
    expect(planOf('renewal', made, month)).toEqual(days.map((day) => `${day}T00:00`));
  });

  it('a charge follows it to its end, and then only a person can ask', async () => {
    await rig.setClock('2026-12-27T00:00:00Z');
    const JANUARY = { purpose: 'renewal', month: '2027-01', throughMonth: '2027-01' } as const;
    const { tenant, id } = await due({ card: 'none' }, JANUARY);
    const planned: (string | undefined)[] = [];
    for (const now of ['2026-12-27', '2026-12-29', '2026-12-31', '2027-01-02']) {
      // Not a second before.
      const at = new Date(`${now}T00:00:00Z`);
      if (planned.length > 0) {
        await rig.setClock(new Date(at.getTime() - 1000));
        await attempt(tenant, id);
      }
      await rig.setClock(at);
      await attempt(tenant, id);
      planned.push((await rowOf(tenant, id)).nextAt?.toISOString().slice(0, 10));
    }
    expect(planned).toEqual(['2026-12-29', '2026-12-31', '2027-01-02', undefined]);
    await rig.setClock('2027-01-05T00:00:00Z');
    await attempt(tenant, id);
    expect((await rowOf(tenant, id)).tries).toBe(4);
    await attempt(tenant, id, ASKED);
    expect((await rowOf(tenant, id)).tries).toBe(5);
  });
});

describe('attempt: lease', () => {
  it('two at once: one try and one payment', async () => {
    const { tenant, id } = await due();
    const answers = await Promise.all([1, 2].map(() => attempt(tenant, id)));
    expect(answers.map(({ state }) => state)).toContain('paid');
    expect((await rowOf(tenant, id)).tries).toBe(1);
    expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
    expect(await ledgerRows(tenant.db)).toHaveLength(1);
  });

  it.each(['claimed', 'opened', 'paid'] as const)(
    'a person asks while another try is at %s: answered, not tried',
    async (point) => {
      const { tenant, id } = await due();
      const [first, second] = await whileAt(
        point,
        (at) => attempt(tenant, id, {}, rig.deps(at)),
        () => attempt(tenant, id, ASKED),
      );
      expect(second).toMatchObject({ state: point === 'claimed' ? 'draft' : 'open', code: null });
      expect(first.state).toBe('paid');
      expect((await rowOf(tenant, id)).tries).toBe(1);
      expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
    },
  );

  it('a person asks the day after a decline: tried at once, although the plan is later', async () => {
    const { tenant, id } = await due();
    await decline(tenant);
    await attempt(tenant, id);
    await rig.advance(DAY - HOUR);
    expect((await attempt(tenant, id)).state).toBe('failed');
    expect((await rowOf(tenant, id)).tries).toBe(1);
    expect((await attempt(tenant, id, ASKED)).state).toBe('paid');
    expect((await rowOf(tenant, id)).tries).toBe(2);
  });

  it('the loser never writes over paid', async () => {
    const { tenant, id } = await due();
    await decline(tenant);
    // Declined; before that is written the customer pays on the page and the webhook books it.
    const deps = depsWith('invoices.pay', async (call, args) => {
      const refused = await call(...args).catch((error: unknown) => error);
      await rig.control(`/mock/invoices/${args[0]}/pay`);
      await syncInvoice(args[0] as string, rig.deps());
      throw refused;
    });
    expect(await attempt(tenant, id, {}, deps)).toEqual({
      state: 'paid',
      code: null,
      paymentUrl: null,
    });
    expect(await eventsOf(tenant.tenantId)).toEqual([received(id)]);
    expect(await messagesOf(tenant.db)).toEqual([]);
  });

  it('the loser never writes over void', async () => {
    const { tenant, id } = await due();
    await decline(tenant);
    const deps = depsWith('invoices.pay', async (call, args) => {
      const refused = await call(...args).catch((error: unknown) => error);
      await change(tenant.db, (tx) => markVoid(tx, id, rig.now()));
      throw refused;
    });
    expect(await attempt(tenant, id, {}, deps)).toEqual({
      state: 'void',
      code: null,
      paymentUrl: null,
    });
    expect(await rowOf(tenant, id)).toMatchObject({
      state: 'void',
      nextAt: START,
      errorCode: null,
    });
    expect(await eventsOf(tenant.tenantId)).toEqual([]);
    expect(await messagesOf(tenant.db)).toEqual([]);
  });

  it('a try whose lease ran out writes nothing over the one that took over', async () => {
    const { tenant, id } = await due();
    await decline(tenant);
    const deps = depsWith('invoices.pay', async (call, args) => {
      const refused = await call(...args).catch((error: unknown) => error);
      await rig.advance(601);
      await claim(tenant.db, id, rig.now());
      throw refused;
    });
    await attempt(tenant, id, {}, deps);
    expect(await rowOf(tenant, id)).toMatchObject({
      state: 'open',
      tries: 2,
      errorCode: null,
      leaseUntil: after(1201),
    });
    expect(await messagesOf(tenant.db)).toEqual([]);
  });
});

describe('attempt: refused', () => {
  const untried = { state: 'draft', code: null, paymentUrl: null };
  async function expectRefused(tenant: FundsTenant, id: string) {
    const before = await rowOf(tenant, id);
    expect(await attempt(tenant, id)).toEqual(untried);
    expect(await attempt(tenant, id, ASKED)).toEqual(untried);
    expect(await rowOf(tenant, id)).toEqual(before);
    expect(await invoicesAt(rig.stripe, tenant.customer)).toEqual([]);
    expect(await eventsOf(tenant.tenantId)).toEqual([]);
  }

  it.each<[string, Partial<FundingRow>]>([
    ['a charge above the agreed budget', { agreedBudgetMinor: 99_999 }],
    ['a tenant that never agreed', { agreedAt: null, agreedBy: null, agreedBudgetMinor: null }],
    ['a tenant without renew', { renew: false }],
  ])('%s', async (_name, funding) => {
    const { tenant, id } = await due();
    await fund(tenant.db, funding);
    await expectRefused(tenant, id);
    await fund(tenant.db, { renew: true, agreedAt: START, agreedBudgetMinor: 100_000 });
    expect((await attempt(tenant, id)).state).toBe('paid');
  });

  it('any charge while another void is unsettled; tried after it is settled', async () => {
    const { tenant, id: old } = await due();
    await decline(tenant);
    await attempt(tenant, old);
    await change(tenant.db, (tx) => markVoid(tx, old, rig.now()));
    const { id } = await dueCharge(tenant, rig.now());
    const before = await rowOf(tenant, id);
    expect(await attempt(tenant, id)).toEqual(untried);
    expect(await attempt(tenant, id, ASKED)).toEqual(untried);
    expect(await rowOf(tenant, id)).toEqual(before);
    // Another tenant is not held up by it.
    const other = await due();
    expect((await attempt(other.tenant, other.id)).state).toBe('paid');
    await settleVoid(tenant.db, old, rig.deps());
    expect((await attempt(tenant, id)).state).toBe('paid');
    expect(await paymentsOf(tenant)).toEqual([
      ['void', 0],
      ['paid', 1],
    ]);
  });
});

describe('attempt: a draft made anew', () => {
  it('the first try ends as stripe, the next one is paid', async () => {
    const { tenant, id } = await due();
    // Somebody adds a line at Stripe: the draft is no longer what the charge says.
    const deps = rig.deps(async (point) => {
      if (point !== 'line_fee') return;
      await rig.stripe.invoiceItems.create({
        customer: tenant.customer,
        invoice: (await rowOf(tenant, id)).stripeInvoiceId as string,
        amount: 500,
        currency: 'eur',
      });
    });
    expect(await attempt(tenant, id, {}, deps)).toEqual({
      state: 'failed',
      code: 'stripe',
      paymentUrl: null,
    });
    expect(await rowOf(tenant, id)).toMatchObject({
      stripeInvoiceId: null,
      nextAt: after(DAY),
      leaseUntil: null,
    });
    expect(await eventsOf(tenant.tenantId)).toEqual([failedWith(id, 'stripe')]);
    await rig.advance(DAY);
    expect((await attempt(tenant, id)).state).toBe('paid');
    expect(await paymentsOf(tenant)).toEqual([['paid', 1]]);
  });
});

describe('attempt: never a debt', () => {
  /** What a failure must not touch: how the workspace stands, and everything else at Stripe. */
  async function standing({ tenantId, customer, db }: FundsTenant, chargeId: string) {
    const [workspace, billing] = await withConn('migrator', 'platform', async (c) => [
      await c.query('select status from platform.tenants where id = $1::uuid', [tenantId]),
      await c.query('select * from platform.tenant_billing where tenant_id = $1::uuid', [tenantId]),
    ]);
    const { data: subscriptions } = await rig.stripe.subscriptions.list({ customer });
    const { stripeInvoiceId } = await db.read((tx) => chargeOf(tx, chargeId));
    const { data: invoices } = await rig.stripe.invoices.list({ customer, limit: 100 });
    const { balance } = (await rig.stripe.customers.retrieve(customer)) as Stripe.Customer;
    return {
      workspace,
      billing,
      stage: await platformApi('migrator').billing_stage(tenantId),
      subscriptions,
      invoices: invoices.filter((invoice) => invoice.id !== stripeInvoiceId),
      charges: (await chargesOf(db)).filter((charge) => charge.id !== chargeId),
      ledger: await ledgerRows(db),
      balance,
    };
  }

  it.each(FAILURES)(
    '$code leaves the subscription, the workspace and other invoices',
    async (f) => {
      const tenant = await agreedTenant(rig, { card: 'subscription' });
      const paid = await dueCharge(tenant, rig.now());
      expect((await attempt(tenant, paid.id)).state).toBe('paid');
      const { currency, customer } = tenant;
      const open = { customer, currency, amount_excluding_tax: 5_000, status: 'open' };
      await rig.control('/mock/invoices', open);
      const { id } = await dueCharge(tenant, rig.now(), { purpose: 'raise' });
      if (f.options?.card === 'none') await rig.control(`/mock/customers/${customer}/cards/remove`);
      if (f.options?.address === null) {
        await rig.stripe.customers.update(customer, { address: '' });
      }
      await f.before?.(tenant);
      const before = await standing(tenant, id);
      expect(before.subscriptions).toHaveLength(1);
      expect(before.charges).toHaveLength(1);
      expect(await attempt(tenant, id, {}, f.deps?.())).toMatchObject({ code: f.code });
      expect(await standing(tenant, id)).toEqual(before);
    },
  );

  it('no text holds a word for owing except to say that nothing is owed', () => {
    const own = Object.entries(notificationTexts).filter(([key]) =>
      key.startsWith('advertising.funds.'),
    );
    expect(own).toHaveLength(12);
    const texts = [...own, ...Object.entries(fundsTexts.renewed)];
    for (const [key, text] of texts) {
      const rest = text.replace(/nothing is owed|you owe nothing/gi, '');
      expect(rest, key).not.toMatch(
        /\bow(e|es|ed|ing)\b|debts?|overdue|\bdue\b|outstanding|arrears|unpaid|remind|must|\bpay now\b|settle|\bbill\b/i,
      );
      if (key.endsWith('body')) {
        expect(text, key).toMatch(/nothing is owed|you owe nothing/i);
        expect(text, key).toMatch(/advertising .*stops when/i);
      }
    }
  });
});
