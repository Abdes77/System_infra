/** The invoice of a charge (Q41.508 to Q41.511), and every way its calls can be repeated. */
import type { TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type ChargeRow, chargeOf, saveCharge } from '../../../src/advertising/funds/charges.ts';
import type { FundsDeps, FundsPoint } from '../../../src/advertising/funds/deps.ts';
import {
  ensureInvoice,
  markVoid,
  payInvoice,
  settleVoid,
} from '../../../src/advertising/funds/invoice.ts';
import {
  Crash,
  change,
  claim,
  claimedCharge,
  crashAt,
  type FundsRig,
  type FundsTenant,
  fundsRig,
  invoicesAt,
  START,
  SWEDEN,
  setCustomer,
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

const DAY_AND_AN_HOUR = 25 * 3_600;
const PAID = { paid: true };
const LINES = [
  ['advertising', 100_000],
  ['fee', 15_000],
];
const POINTS: FundsPoint[] = [
  'draft',
  'stored',
  'line_advertising',
  'line_fee',
  'finalized',
  'opened',
  'paid',
];

const rowOf = (db: TenantDb, id: string) => db.read((tx) => chargeOf(tx, id));
const invoicesOf = (tenant: FundsTenant) => invoicesAt(rig.stripe, tenant.customer);
/** The stand-in's client with one call changed, as the dependencies of a call. */
const depsWith = (
  path: `${string}.${string}`,
  around: Parameters<typeof withCall>[2],
): FundsDeps => ({
  ...rig.deps(),
  stripe: withCall(rig.stripe, path, around),
});

/** What an attempt does between its claim and its booking. */
async function attempt(db: TenantDb, charge: ChargeRow, deps = rig.deps()) {
  const invoice = await ensureInvoice(db, charge, deps);
  return typeof invoice === 'string' ? invoice : payInvoice(db, charge, deps);
}
async function charged(options: Parameters<FundsRig['tenant']>[0] = {}) {
  const tenant = await rig.tenant(options);
  return { ...tenant, tenant, charge: await claimedCharge(tenant, rig.now()) };
}
/** One invoice with two lines, paid once, and it is the one the row knows. */
async function expectPaidOnce(tenant: FundsTenant, chargeId: string) {
  const { stripeInvoiceId: id } = await rowOf(tenant.db, chargeId);
  expect(await invoicesOf(tenant)).toEqual([{ id, status: 'paid', lines: LINES, payments: 1 }]);
}
const refusal = (message = 'refused') =>
  new rig.stripe.errors.StripeInvalidRequestError({
    type: 'invalid_request_error',
    message,
    statusCode: 400,
  });

describe('invoice: two lines and a footer', () => {
  it('advertising and fee, tax by Stripe, the percentage and the notice in the footer', async () => {
    const { db, tenantId, customer, charge, card } = await charged();
    const invoice = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
    expect(invoice).toMatchObject({
      status: 'open',
      customer,
      currency: 'eur',
      collection_method: 'charge_automatically',
      auto_advance: false,
      automatic_tax: { enabled: true, status: 'complete' },
      total_excluding_tax: 115_000,
      total: 143_750,
    });
    expect(invoice.metadata).toEqual({
      kind: 'advertising_funds',
      tenantId,
      chargeId: charge.id,
    });
    expect(invoice.footer).toContain('Our service fee is 15% of the advertising budget');
    expect(invoice.footer).toContain('https://support.google.com/adspolicy/answer/9457109');
    expect(
      invoice.lines.data.map((line) => [line.description, line.metadata, line.amount]),
    ).toEqual([
      ['Advertising budget', { part: 'advertising' }, 100_000],
      ['Service fee', { part: 'fee' }, 15_000],
    ]);
    const sent = rig.mock.state.invoiceLines.get(invoice.id) as Record<string, unknown>[];
    for (const line of sent) {
      expect(line).toMatchObject({ tax_behavior: 'exclusive', tax_code: 'txcd_20060002' });
    }
    expect(await rowOf(db, charge.id)).toMatchObject({
      state: 'open',
      stripeInvoiceId: invoice.id,
      paymentUrl: invoice.hosted_invoice_url,
    });

    const given: unknown[] = [];
    const deps = depsWith('invoices.pay', (call, args) => {
      given.push(...args);
      return call(...args);
    });
    expect(await payInvoice(db, charge, deps)).toEqual(PAID);
    expect(given).toEqual([
      invoice.id,
      { payment_method: card, off_session: true },
      { idempotencyKey: `ads:${charge.id}:pay:1` },
    ]);
    // Paid already: no second payment, and nothing is booked here.
    expect(await payInvoice(db, charge, rig.deps())).toEqual(PAID);
    expect((await rowOf(db, charge.id)).state).toBe('open');
  });

  it('a fee of 0 is a second line of 0; a part of a percent is written as it is', async () => {
    const tenant = await rig.tenant();
    const charge = await claimedCharge(tenant, rig.now(), { feeBp: 0 });
    const invoice = (await ensureInvoice(tenant.db, charge, rig.deps())) as Stripe.Invoice;
    expect(invoice.footer).toContain('fee is 0% of');
    expect((await invoicesOf(tenant))[0]?.lines).toEqual([
      ['advertising', 100_000],
      ['fee', 0],
    ]);
    const other = await rig.tenant();
    const odd = await claimedCharge(other, rig.now(), { feeBp: 1_234 });
    const { footer } = (await ensureInvoice(other.db, odd, rig.deps())) as Stripe.Invoice;
    expect(footer).toContain('fee is 12.34% of');
  });

  it('the card of the subscription pays; without any card the invoice stays open', async () => {
    const one = await charged({ card: 'subscription' });
    expect(await attempt(one.db, one.charge)).toEqual(PAID);
    const none = await charged({ card: 'none' });
    expect(await attempt(none.db, none.charge)).toEqual({ paid: false, reason: 'no_card' });
    const [invoice] = await invoicesOf(none.tenant);
    expect(invoice).toMatchObject({ status: 'open', payments: 0 });
    // The customer pays on the hosted page; the next look sees it.
    await rig.control(`/mock/invoices/${invoice?.id}/pay`);
    expect(await attempt(none.db, none.charge)).toEqual(PAID);
    await expectPaidOnce(none.tenant, none.charge.id);
  });

  it('a payment that Stripe took but does not have yet is not paid', async () => {
    const { db, charge } = await charged();
    const deps = depsWith('invoices.pay', async (_call, [id]) =>
      rig.stripe.invoices.retrieve(String(id)),
    );
    expect(await attempt(db, charge, deps)).toEqual({ paid: false, reason: 'not_open' });
  });

  it('only the customer of the tenant alone is charged', async () => {
    const { db, tenantId, charge, tenant, customer } = await charged();
    await setCustomer(tenantId, null);
    await expect(ensureInvoice(db, charge, rig.deps())).rejects.toThrow('no customer');
    expect(await invoicesOf(tenant)).toEqual([]);
    // It gets another one after its invoice was opened: the old one is not charged any more.
    await setCustomer(tenantId, customer);
    await ensureInvoice(db, charge, rig.deps());
    await setCustomer(tenantId, (await rig.stripe.customers.create({})).id);
    await expect(payInvoice(db, charge, rig.deps())).rejects.toThrow('customer to charge');
    expect((await invoicesOf(tenant))[0]).toMatchObject({ status: 'open', payments: 0 });
  });

  it('a charge of 0 never gets an invoice', async () => {
    const tenant = await rig.tenant();
    const charge = await claimedCharge(tenant, rig.now(), { mediaMinor: 0 });
    expect(charge.state).toBe('paid');
    await expect(ensureInvoice(tenant.db, charge, rig.deps())).rejects.toThrow('no invoice');
    expect(await payInvoice(tenant.db, charge, rig.deps())).toMatchObject({ paid: false });
    expect(await invoicesOf(tenant)).toEqual([]);
  });
});

describe('invoice: a crash after each call', () => {
  it.each(POINTS)('at %s: the same try goes on', async (point) => {
    const { db, tenant, charge } = await charged();
    await expect(attempt(db, charge, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
    expect(await attempt(db, charge)).toEqual(PAID);
    await expectPaidOnce(tenant, charge.id);
  });

  it.each(POINTS)('at %s: the next try goes on', async (point) => {
    const { db, tenant, charge } = await charged();
    await expect(attempt(db, charge, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
    expect(await attempt(db, await claim(db, charge.id, rig.now()))).toEqual(PAID);
    await expectPaidOnce(tenant, charge.id);
  });

  it('a draft that no row knows is found on a later page of the list', async () => {
    const { db, tenant, charge, customer } = await charged();
    await expect(attempt(db, charge, rig.deps(crashAt('draft')))).rejects.toThrow(Crash);
    const [draft] = await invoicesOf(tenant);
    // Newer ones stand before it: more than a page of them, one with the id of another charge.
    await rig.advance(60);
    const others = Array.from({ length: 101 }, (_, i) =>
      rig.stripe.invoices.create({ customer, metadata: i === 0 ? { chargeId: 'other' } : {} }),
    );
    await Promise.all(others);
    const next = await claim(db, charge.id, rig.now());
    expect(await ensureInvoice(db, next, rig.deps())).toMatchObject({ id: draft?.id });
  });
});

describe('invoice: after 24 hours', () => {
  it.each(POINTS)('at %s: Stripe has forgotten the keys', async (point) => {
    const { db, tenant, charge } = await charged();
    await expect(attempt(db, charge, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
    await rig.advance(DAY_AND_AN_HOUR);
    // Also with the keys of the first try.
    expect(await attempt(db, charge)).toEqual(PAID);
    await expectPaidOnce(tenant, charge.id);
  });
});

describe('invoice: a saved error is not replayed', () => {
  it('an address that was missing is corrected: the next try finalises the same draft', async () => {
    const { db, tenant, charge, customer } = await charged({ address: null });
    const isRefused = { code: 'customer_tax_location_invalid' };
    await expect(attempt(db, charge)).rejects.toMatchObject(isRefused);
    const [draft] = await invoicesOf(tenant);
    expect(draft).toMatchObject({ status: 'draft', lines: LINES });
    await rig.stripe.customers.update(customer, { address: SWEDEN });
    // The key of the same try would answer the old error for a day.
    await expect(attempt(db, charge)).rejects.toMatchObject(isRefused);
    expect(await attempt(db, await claim(db, charge.id, rig.now()))).toEqual(PAID);
    await expectPaidOnce(tenant, charge.id);
    expect((await rowOf(db, charge.id)).stripeInvoiceId).toBe(draft?.id);
  });

  it('a card that was declined is tried again by the next try', async () => {
    const { db, tenant, charge, customer } = await charged();
    await rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
    await expect(attempt(db, charge)).rejects.toMatchObject({ code: 'card_declined' });
    await expect(attempt(db, charge)).rejects.toMatchObject({ code: 'card_declined' });
    expect(await attempt(db, await claim(db, charge.id, rig.now()))).toEqual(PAID);
    await expectPaidOnce(tenant, charge.id);
  });
});

describe('invoice: made anew', () => {
  /** The first draft is gone, the row knows none, and the next try makes one good invoice. */
  async function expectAnew({ db, tenant, charge }: Awaited<ReturnType<typeof charged>>) {
    expect(await invoicesOf(tenant)).toEqual([]);
    expect(await rowOf(db, charge.id)).toMatchObject({ stripeInvoiceId: null, state: 'draft' });
    expect(await attempt(db, await claim(db, charge.id, rig.now()))).toEqual(PAID);
    await expectPaidOnce(tenant, charge.id);
  }

  it.each(['advertising', 'fee'])('the line %s fails for good', async (part) => {
    const made = await charged();
    const deps = depsWith('invoiceItems.create', (call, [input, options]) => {
      const line = input as Stripe.InvoiceItemCreateParams;
      const isBroken = line.metadata && 'part' in line.metadata && line.metadata.part === part;
      return call(isBroken ? { ...line, currency: 'usd' } : line, options);
    });
    expect(await attempt(made.db, made.charge, deps)).toBe('again');
    await expectAnew(made);
  });

  it('a line whose error may pass keeps the draft; one that is there after a 500 counts', async () => {
    const { db, tenant, charge } = await charged();
    const { StripeAPIError, StripeConnectionError, StripeRateLimitError } = rig.stripe.errors;
    const type = 'api_error';
    for (const error of [
      new StripeConnectionError({ type, message: 'no answer' }),
      new StripeRateLimitError({ type, message: 'too many', statusCode: 429 }),
    ]) {
      const deps = depsWith('invoiceItems.create', async () => {
        throw error;
      });
      await expect(attempt(db, charge, deps)).rejects.toBe(error);
    }
    const [draft] = await invoicesOf(tenant);
    expect(draft).toMatchObject({ status: 'draft', lines: [] });
    const deps = depsWith('invoiceItems.create', async (call, args) => {
      await call(...args);
      throw new StripeAPIError({ type, message: 'unknown', statusCode: 500 });
    });
    expect(await attempt(db, charge, deps)).toEqual(PAID);
    await expectPaidOnce(tenant, charge.id);
    expect((await rowOf(db, charge.id)).stripeInvoiceId).toBe(draft?.id);
  });

  it.each([
    ['a third line', { part: 'other' }, 'line_fee'],
    ['another amount', { part: 'advertising' }, 'stored'],
  ] as const)('wrong lines: %s', async (_name, metadata, point) => {
    const made = await charged();
    const dying = attempt(made.db, made.charge, rig.deps(crashAt(point)));
    await expect(dying).rejects.toThrow(Crash);
    const [draft] = await invoicesOf(made.tenant);
    await rig.stripe.invoiceItems.create({ invoice: draft?.id as string, amount: 5, metadata });
    expect(await attempt(made.db, made.charge)).toBe('again');
    await expectAnew(made);
  });

  it('a discount of the customer would make the invoice too small: it is never finalised', async () => {
    const made = await charged();
    const deps = depsWith('invoices.retrieve', async (call, args) => ({
      ...((await call(...args)) as Stripe.Invoice),
      total_discount_amounts: [{ amount: 10, discount: 'di_1' }],
    }));
    expect(await attempt(made.db, made.charge, deps)).toBe('again');
    await expectAnew(made);
  });

  it('a stored draft that is gone at Stripe', async () => {
    const made = await charged();
    const dying = attempt(made.db, made.charge, rig.deps(crashAt('line_fee')));
    await expect(dying).rejects.toThrow(Crash);
    const [draft] = await invoicesOf(made.tenant);
    await rig.stripe.invoices.del(draft?.id as string);
    expect(await attempt(made.db, made.charge)).toBe('again');
    // The same try again: its key answers with the deleted invoice, and that does no harm.
    expect(await attempt(made.db, made.charge)).toBe('again');
    await expectAnew(made);
  });

  it('gone just before it is finalised', async () => {
    const made = await charged();
    const deps = depsWith('invoices.finalizeInvoice', async (call, args) => {
      await rig.stripe.invoices.del(String(args[0]));
      return call(...args);
    });
    expect(await attempt(made.db, made.charge, deps)).toBe('again');
    await expectAnew(made);
  });

  it('a crash between the deletion and clearing the id', async () => {
    const made = await charged();
    const dying = attempt(made.db, made.charge, rig.deps(crashAt('stored')));
    await expect(dying).rejects.toThrow(Crash);
    const [draft] = await invoicesOf(made.tenant);
    const input = { invoice: draft?.id as string, amount: 5 };
    await rig.stripe.invoiceItems.create(input);
    const deps = depsWith('invoices.del', async (call, args) => {
      await call(...args);
      throw new Crash('stored');
    });
    await expect(attempt(made.db, made.charge, deps)).rejects.toThrow(Crash);
    expect((await rowOf(made.db, made.charge.id)).stripeInvoiceId).toBe(draft?.id);
    const next = await claim(made.db, made.charge.id, rig.now());
    expect(await attempt(made.db, next)).toBe('again');
    await expectAnew(made);
  });

  it('the tenant got another customer: the draft of the old one is never finalised', async () => {
    const { db, tenant, charge } = await charged();
    await expect(attempt(db, charge, rig.deps(crashAt('line_fee')))).rejects.toThrow(Crash);
    const { id: customer } = await rig.stripe.customers.create({ address: SWEDEN });
    await rig.control(`/mock/customers/${customer}/cards`);
    await setCustomer(tenant.tenantId, customer);
    expect(await attempt(db, charge)).toBe('again');
    expect(await invoicesOf(tenant)).toEqual([]);
    expect(await attempt(db, await claim(db, charge.id, rig.now()))).toEqual(PAID);
    await expectPaidOnce({ ...tenant, customer }, charge.id);
  });

  it('a charge booked as paid keeps the id of its invoice, whatever Stripe says', async () => {
    const { db, charge } = await charged();
    await expect(attempt(db, charge, rig.deps(crashAt('stored')))).rejects.toThrow(Crash);
    const { stripeInvoiceId } = await rowOf(db, charge.id);
    await rig.stripe.invoices.del(stripeInvoiceId as string);
    await change(db, (tx) => saveCharge(tx, charge.id, { state: 'paid' }));
    expect(await ensureInvoice(db, charge, rig.deps())).toBe('again');
    expect(await rowOf(db, charge.id)).toMatchObject({ state: 'paid', stripeInvoiceId });
  });

  it('a draft no row knows that somebody finalised and voided at Stripe is left alone', async () => {
    const { db, tenant, charge } = await charged();
    await expect(attempt(db, charge, rig.deps(crashAt('draft')))).rejects.toThrow(Crash);
    const [lost] = await invoicesOf(tenant);
    await rig.stripe.invoiceItems.create({ invoice: lost?.id as string, amount: 1_000 });
    await rig.stripe.invoices.finalizeInvoice(lost?.id as string);
    await rig.stripe.invoices.voidInvoice(lost?.id as string);
    expect(await attempt(db, await claim(db, charge.id, rig.now()))).toEqual(PAID);
    expect(await invoicesOf(tenant)).toMatchObject([
      { id: lost?.id, status: 'void', payments: 0 },
      { status: 'paid', lines: LINES, payments: 1 },
    ]);
  });

  it('one that somebody voided at Stripe is answered as it is, and not paid', async () => {
    const { db, tenant, charge } = await charged();
    const opened = (await ensureInvoice(db, charge, rig.deps())) as Stripe.Invoice;
    await rig.stripe.invoices.voidInvoice(opened.id);
    expect(await ensureInvoice(db, charge, rig.deps())).toMatchObject({ status: 'void' });
    expect(await payInvoice(db, charge, rig.deps())).toEqual({ paid: false, reason: 'not_open' });
    expect(await invoicesOf(tenant)).toHaveLength(1);
  });
});

describe('invoice: void', () => {
  const voided = (db: TenantDb, id: string) => change(db, (tx) => markVoid(tx, id, rig.now()));
  /** A charge whose attempt died at the point, voided afterwards. */
  async function voidedAt(point: FundsPoint) {
    const made = await charged();
    await expect(attempt(made.db, made.charge, rig.deps(crashAt(point)))).rejects.toThrow(Crash);
    await voided(made.db, made.charge.id);
    return { ...made, settle: (deps = rig.deps()) => settleVoid(made.db, made.charge.id, deps) };
  }
  const UNSETTLED = { state: 'void', nextAt: START };
  const SETTLED = { state: 'void', nextAt: null };

  it('without a stored id it is settled at once, and Stripe is not asked', async () => {
    const { db, charge } = await charged();
    await voided(db, charge.id);
    expect(await rowOf(db, charge.id)).toMatchObject(SETTLED);
    const stripe = new Proxy({} as Stripe, {
      get: () => {
        throw new Error('no call');
      },
    });
    expect(await settleVoid(db, charge.id, { stripe })).toBe('void');
    expect(await ensureInvoice(db, charge, rig.deps())).toBe('void');
  });

  it('a draft is deleted', async () => {
    const { db, tenant, charge, settle } = await voidedAt('line_fee');
    expect(await rowOf(db, charge.id)).toMatchObject(UNSETTLED);
    expect(await settle()).toBe('void');
    expect(await rowOf(db, charge.id)).toMatchObject(SETTLED);
    expect(await invoicesOf(tenant)).toEqual([]);
  });

  it('an open invoice is voided, and a repeat changes nothing', async () => {
    const { db, tenant, charge, settle } = await voidedAt('opened');
    // The process dies after Stripe answered: the void is unsettled still, and done again.
    await expect(settle(rig.deps(crashAt('voided')))).rejects.toThrow(Crash);
    expect(await rowOf(db, charge.id)).toMatchObject(UNSETTLED);
    expect(await settle()).toBe('void');
    expect(await settle()).toBe('void');
    expect(await rowOf(db, charge.id)).toMatchObject(SETTLED);
    expect(await invoicesOf(tenant)).toMatchObject([{ status: 'void', payments: 0 }]);
  });

  it('one that was paid meanwhile says so, and stays unsettled', async () => {
    const { db, tenant, charge, settle } = await voidedAt('opened');
    const [invoice] = await invoicesOf(tenant);
    await rig.control(`/mock/invoices/${invoice?.id}/pay`);
    expect(await settle()).toBe('paid');
    expect(await rowOf(db, charge.id)).toMatchObject(UNSETTLED);
    // Once its money is booked the void is settled, and nobody has to act on it again.
    await change(db, (tx) => saveCharge(tx, charge.id, { nextAt: null }));
    expect(await settle()).toBe('void');
  });

  it('one that is deleted already is settled', async () => {
    const { db, tenant, charge, settle } = await voidedAt('stored');
    const [invoice] = await invoicesOf(tenant);
    await rig.stripe.invoices.del(invoice?.id as string);
    expect(await settle()).toBe('void');
    expect(await rowOf(db, charge.id)).toMatchObject(SETTLED);
  });

  it('Stripe is silent, or a payment is under way: it throws and stays unsettled', async () => {
    const { db, charge, settle } = await voidedAt('opened');
    const silent = new rig.stripe.errors.StripeConnectionError({
      type: 'api_error',
      message: 'no answer',
    });
    const busy = refusal('a payment is under way');
    let calls = 0;
    for (const error of [silent, busy]) {
      const deps = depsWith('invoices.voidInvoice', async () => {
        calls += 1;
        throw error;
      });
      await expect(settle(deps)).rejects.toBe(error);
    }
    // An invoice that did not change is not asked for twice.
    expect(calls).toBe(2);
    const deaf = depsWith('invoices.retrieve', async () => {
      throw silent;
    });
    await expect(settle(deaf)).rejects.toBe(silent);
    expect(await rowOf(db, charge.id)).toMatchObject(UNSETTLED);
    expect(await settle()).toBe('void');
  });

  it('an invoice that changes under the call is read again', async () => {
    const draft = await voidedAt('line_fee');
    const finalisedFirst = depsWith('invoices.del', async (call, args) => {
      await rig.stripe.invoices.finalizeInvoice(String(args[0]));
      return call(...args);
    });
    expect(await draft.settle(finalisedFirst)).toBe('void');
    expect(await invoicesOf(draft.tenant)).toMatchObject([{ status: 'void', payments: 0 }]);

    const open = await voidedAt('opened');
    const paidFirst = depsWith('invoices.voidInvoice', async (call, args) => {
      await rig.control(`/mock/invoices/${args[0]}/pay`);
      return call(...args);
    });
    expect(await open.settle(paidFirst)).toBe('paid');
    expect(await rowOf(open.db, open.charge.id)).toMatchObject(UNSETTLED);
  });

  it('a failed charge can be voided; a paid one stays; only a void one can be settled', async () => {
    const { db, charge } = await charged();
    await expect(settleVoid(db, charge.id, rig.deps())).rejects.toThrow('not void');
    for (const [state, after] of [
      ['paid', 'paid'],
      ['failed', 'void'],
    ] as const) {
      await change(db, (tx) => saveCharge(tx, charge.id, { state }));
      await voided(db, charge.id);
      expect((await rowOf(db, charge.id)).state).toBe(after);
    }
  });
});

describe('invoice: what Stripe is told', () => {
  it('no name, address or e-mail in metadata, keys or thrown messages; every write has a key', async () => {
    const { db, tenant, customer, charge } = await charged({ address: null });
    const secrets = ['Selma Quist', 'selma.quist@example.test', 'Hemliga gatan 7', 'Funds test'];
    const [name, email, line1] = secrets;
    // A country that does not exist, so that finalising is refused once.
    const address = { line1, country: 'ZZ' };
    await rig.stripe.customers.update(customer, { name, email, address });

    const sent: Stripe.RequestEvent[] = [];
    const listener = (event: Stripe.RequestEvent) => sent.push(event);
    const messages: string[] = [];
    const failing = async () => {
      const next = await claim(db, charge.id, rig.now());
      messages.push(await attempt(db, next).then(String, (error: Error) => error.message));
    };
    rig.stripe.on('request', listener);
    await failing();
    await rig.stripe.customers.update(customer, { address: { ...SWEDEN, line1 } });
    const before = sent.pop();
    expect(before?.method).toBe('POST');
    await rig.control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
    await failing();
    await setCustomer(tenant.tenantId, null);
    await failing();
    await setCustomer(tenant.tenantId, customer);
    expect(await attempt(db, await claim(db, charge.id, rig.now()))).toEqual(PAID);
    rig.stripe.off('request', listener);
    expect(messages).toHaveLength(3);

    // The stand-in keeps the whole request beside its key.
    const kept = rig.mock.state.idempotency as Map<string, { fingerprint: string }>;
    const keys = sent.flatMap((event) => (event.method === 'POST' ? [event.idempotency_key] : []));
    const { stripeInvoiceId: id } = await rowOf(db, charge.id);
    expect(keys).toEqual([
      `ads:${charge.id}:draft:2`,
      `ads:${id}:advertising`,
      `ads:${id}:fee`,
      `ads:${id}:finalize:2`,
      `ads:${id}:finalize:3`,
      `ads:${charge.id}:pay:3`,
      `ads:${charge.id}:pay:5`,
    ]);
    const received = keys.map((key) => kept.get(String(key))?.fingerprint);
    expect(received).not.toContain(undefined);
    const all = JSON.stringify([received, sent.map((event) => event.path), keys, messages]);
    for (const secret of secrets) expect(all).not.toContain(secret);
    expect(all).not.toContain('@');
  });
});
