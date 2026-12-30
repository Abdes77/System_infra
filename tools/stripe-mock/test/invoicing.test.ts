// The stand-in's one-off invoices (TADYS05a): from draft to paid or void, what it refuses, tax,
// balance and minimum, idempotency and its clock, through the product's own Stripe client.
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
import { startStripeMock } from '../server.mjs';

type Mock = Awaited<ReturnType<typeof startStripeMock>>;
interface Sent {
  type: string;
  created: number;
  data: { object: Record<string, unknown>; previous_attributes?: Record<string, unknown> };
}

let mock: Mock;
let stripe: Stripe;
const sent: Sent[] = [];
const signatures: string[] = [];
const DAY = 86_400;
const SWEDEN = { country: 'SE', postal_code: '111 51', city: 'Stockholm', line1: 'Gatan 1' };

beforeAll(async () => {
  mock = await startStripeMock({
    port: 0,
    deliver: async (payload: string, headers: Record<string, string>) => {
      sent.push(JSON.parse(payload) as Sent);
      signatures.push(headers['stripe-signature'] as string);
      return { status: 200 };
    },
  });
  stripe = createStripeClient({ mockUrl: mock.url });
});
afterEach(async () => {
  await control('/mock/clock', { now: null });
});
afterAll(async () => {
  await mock.close();
});

async function raw(path: string, body: unknown): Promise<Response> {
  return fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
async function control<T = Record<string, unknown>>(path: string, body: unknown = {}): Promise<T> {
  const res = await raw(path, body);
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}
const setClock = (now: number | null) => control('/mock/clock', { now });

/** The error a call is refused with; a call that succeeds fails the test. */
async function refusal(call: Promise<unknown>): Promise<Stripe.errors.StripeError> {
  try {
    await call;
  } catch (error) {
    // By its fields: the client's own copy of the library made the error.
    if ((error as Stripe.errors.StripeError).rawType) return error as Stripe.errors.StripeError;
    throw error;
  }
  throw new Error('expected a refusal of Stripe');
}
/** Type, code and status, as the calling code looks at them. */
async function refused(call: Promise<unknown>) {
  const error = await refusal(call);
  return [error.statusCode, error.rawType, error.code];
}

interface Made {
  address?: Stripe.AddressParam | null;
  card?: 'customer' | 'none' | null;
  balance?: number;
  currency?: string;
}
async function customerWith(made: Made = {}): Promise<{ id: string; card: string }> {
  const { address = SWEDEN, card = 'customer', balance, currency = 'eur' } = made;
  const { id } = await stripe.customers.create({
    email: 'a@example.test',
    ...(address && { address }),
  });
  if (balance) await stripe.customers.createBalanceTransaction(id, { amount: balance, currency });
  const saved = card
    ? await control<Stripe.PaymentMethod>(`/mock/customers/${id}/cards`, { default: card })
    : null;
  return { id, card: saved?.id ?? '' };
}
const readCustomer = async (id: string) => (await stripe.customers.retrieve(id)) as Stripe.Customer;
const balances = async (id: string) =>
  (await stripe.customers.listBalanceTransactions(id)).data
    .map((t) => [t.type, t.amount])
    .reverse();

/** A draft with one line per amount. */
async function draft(customer: string, amounts: number[], more: Stripe.InvoiceCreateParams = {}) {
  const invoice = await stripe.invoices.create({ customer, currency: 'eur', ...more });
  for (const amount of amounts) {
    await stripe.invoiceItems.create({
      customer,
      invoice: invoice.id,
      amount,
      currency: invoice.currency,
      tax_behavior: 'exclusive',
      tax_code: 'txcd_20060002',
    });
  }
  return invoice.id as string;
}
async function open(customer: string, amounts: number[], more: Stripe.InvoiceCreateParams = {}) {
  return stripe.invoices.finalizeInvoice(await draft(customer, amounts, more));
}
const TAXED: Stripe.InvoiceCreateParams = { automatic_tax: { enabled: true } };

describe('stand-in invoices: life', () => {
  it('an invoice with two items goes draft, open, paid; its payment is found both ways', async () => {
    const { id: customer, card } = await customerWith();
    const n = sent.length;
    const made = await stripe.invoices.create({
      customer,
      currency: 'eur',
      collection_method: 'charge_automatically',
      auto_advance: false,
      automatic_tax: { enabled: true },
      pending_invoice_items_behavior: 'exclude',
      footer: 'Prepaid',
      metadata: { kind: 'advertising_funds', chargeId: 'c1' },
    });
    expect(made).toMatchObject({
      status: 'draft',
      billing_reason: 'manual',
      auto_advance: false,
      footer: 'Prepaid',
      metadata: { kind: 'advertising_funds', chargeId: 'c1' },
      number: null,
      hosted_invoice_url: null,
      ending_balance: null,
    });
    const id = made.id as string;
    const parts = { advertising: 10_000, fee: 1_500 };
    for (const [part, amount] of Object.entries(parts)) {
      const item = await stripe.invoiceItems.create({
        customer,
        invoice: id,
        amount,
        currency: 'eur',
        description: part,
        tax_behavior: 'exclusive',
        tax_code: 'txcd_20060002',
        metadata: { part },
      });
      expect(item).toMatchObject({
        object: 'invoiceitem',
        amount,
        invoice: id,
        metadata: { part },
      });
    }
    const read = await stripe.invoices.retrieve(id);
    expect(read).toMatchObject({ status: 'draft', subtotal: 11_500, total: 14_375 });
    expect(read.lines.data.map((l) => [l.description, l.amount, l.metadata])).toEqual([
      ['advertising', 10_000, { part: 'advertising' }],
      ['fee', 1_500, { part: 'fee' }],
    ]);
    expect((await stripe.invoicePayments.list({ invoice: id })).data).toEqual([]);

    const finalized = await stripe.invoices.finalizeInvoice(id, { auto_advance: false });
    expect(finalized).toMatchObject({
      status: 'open',
      amount_due: 14_375,
      amount_remaining: 14_375,
      amount_paid: 0,
      starting_balance: 0,
      ending_balance: 0,
      attempted: false,
    });
    expect(finalized.number).toBeTruthy();
    expect(finalized.hosted_invoice_url).toContain(id);
    expect(finalized.status_transitions.finalized_at).toBeGreaterThan(0);
    const [waiting] = (await stripe.invoicePayments.list({ invoice: id })).data;
    expect(waiting).toMatchObject({ status: 'open', amount_paid: null, amount_requested: 14_375 });

    const paid = await stripe.invoices.pay(id, { payment_method: card, off_session: true });
    expect(paid).toMatchObject({
      status: 'paid',
      amount_paid: 14_375,
      amount_remaining: 0,
      attempted: true,
      attempt_count: 1,
    });
    expect(paid.status_transitions.paid_at).toBeGreaterThan(0);
    const byInvoice = await stripe.invoicePayments.list({ invoice: id });
    expect(byInvoice.data).toHaveLength(1);
    expect(byInvoice.data[0]).toMatchObject({
      id: waiting?.id,
      object: 'invoice_payment',
      amount_paid: 14_375,
      currency: 'eur',
      invoice: id,
      is_default: true,
      status: 'paid',
      payment: { type: 'payment_intent' },
    });
    const intent = byInvoice.data[0]?.payment.payment_intent as string;
    const byIntent = await stripe.invoicePayments.list({
      payment: { type: 'payment_intent', payment_intent: intent },
    });
    expect(byIntent.data).toEqual(byInvoice.data);
    expect((await stripe.invoicePayments.list({ invoice: id, status: 'open' })).data).toEqual([]);

    const events = sent.slice(n);
    expect(events.map((e) => e.type)).toEqual(['invoice.paid']);
    expect(events[0]?.data.object).toMatchObject({
      id,
      status: 'paid',
      metadata: { kind: 'advertising_funds', chargeId: 'c1' },
    });
  });

  it('lists invoices of a customer, drafts brought up to date', async () => {
    const { id: customer } = await customerWith();
    const first = await draft(customer, [1_000]);
    const second = await open(customer, [2_000]);
    const list = await stripe.invoices.list({ customer });
    expect(list.data.map((i) => [i.id, i.status, i.total])).toEqual([
      [second.id, 'open', 2_000],
      [first, 'draft', 1_000],
    ]);
    const drafts = await stripe.invoices.list({ customer, status: 'draft' });
    expect(drafts.data.map((i) => i.id)).toEqual([first]);
  });

  it('shows ten lines on the invoice and pages all of them in the order they were added', async () => {
    const { id: customer } = await customerWith();
    const amounts = Array.from({ length: 12 }, (_, i) => 100 + i);
    const id = await draft(customer, amounts);
    const invoice = await stripe.invoices.retrieve(id);
    expect(invoice.lines.data.map((l) => l.amount)).toEqual(amounts.slice(0, 10));
    expect(invoice.lines.has_more).toBe(true);
    const seen: number[] = [];
    for await (const line of stripe.invoices.listLineItems(id, { limit: 5 }))
      seen.push(line.amount);
    expect(seen).toEqual(amounts);
  });

  it('a deleted draft can no longer be read, listed, filled or deleted', async () => {
    const { id: customer } = await customerWith();
    const id = await draft(customer, [1_000]);
    expect(await stripe.invoices.del(id)).toEqual(
      expect.objectContaining({ id, object: 'invoice', deleted: true }),
    );
    expect(await refused(stripe.invoices.retrieve(id))).toEqual([
      404,
      'invalid_request_error',
      'resource_missing',
    ]);
    expect((await refusal(stripe.invoices.del(id))).code).toBe('resource_missing');
    expect((await refusal(stripe.invoices.listLineItems(id))).code).toBe('resource_missing');
    expect((await refusal(stripe.invoicePayments.list({ invoice: id }))).code).toBe(
      'resource_missing',
    );
    const item = stripe.invoiceItems.create({ customer, invoice: id, amount: 1, currency: 'eur' });
    expect((await refusal(item)).code).toBe('resource_missing');
    expect((await stripe.invoices.list({ customer })).data).toEqual([]);
  });

  it('voids an open invoice: terminal, its payment canceled, invoice.voided sent', async () => {
    const { id: customer } = await customerWith();
    const invoice = await open(customer, [1_000]);
    const n = sent.length;
    const gone = await stripe.invoices.voidInvoice(invoice.id as string);
    expect(gone.status).toBe('void');
    expect(gone.status_transitions.voided_at).toBeGreaterThan(0);
    const [payment] = (await stripe.invoicePayments.list({ invoice: invoice.id })).data;
    expect(payment).toMatchObject({ status: 'canceled', amount_paid: null });
    expect(sent.slice(n).map((e) => [e.type, e.data.object.id, e.data.object.status])).toEqual([
      ['invoice.voided', invoice.id, 'void'],
    ]);
  });

  it('takes the default card of the invoice, else of the customer, and pays out of band', async () => {
    const { id: customer, card } = await customerWith();
    expect((await readCustomer(customer)).invoice_settings.default_payment_method).toBe(card);
    const paid = await stripe.invoices.pay((await open(customer, [1_000])).id as string);
    expect(paid.status).toBe('paid');

    const second = await open(customer, [1_000]);
    const outside = await stripe.invoices.pay(second.id as string, { paid_out_of_band: true });
    expect(outside).toMatchObject({ status: 'paid', amount_remaining: 0 });
    const payments = await stripe.invoicePayments.list({ invoice: second.id, status: 'paid' });
    expect(payments.data).toEqual([]);
  });

  it('answers the cards of a customer; the default is set, unset and lost with the card', async () => {
    const { id: customer, card } = await customerWith({ card: 'none' });
    expect((await readCustomer(customer)).invoice_settings.default_payment_method).toBeNull();
    const set = await stripe.customers.update(customer, {
      invoice_settings: { default_payment_method: card },
    });
    expect(set.invoice_settings.default_payment_method).toBe(card);
    const listed = await stripe.customers.listPaymentMethods(customer);
    expect(listed.data.map((pm) => [pm.id, pm.type, pm.customer])).toEqual([
      [card, 'card', customer],
    ]);
    expect((await stripe.paymentMethods.list({ customer, type: 'card' })).data).toEqual(
      listed.data,
    );
    expect((await stripe.paymentMethods.retrieve(card)).card?.last4).toBe('4242');
    expect((await stripe.customers.retrievePaymentMethod(customer, card)).id).toBe(card);

    const other = await customerWith();
    expect(
      await refused(
        stripe.customers.update(customer, {
          invoice_settings: { default_payment_method: other.card },
        }),
      ),
    ).toEqual([400, 'invalid_request_error', 'resource_missing']);

    expect(await control(`/mock/customers/${customer}/cards/remove`)).toEqual({ removed: [card] });
    expect((await readCustomer(customer)).invoice_settings.default_payment_method).toBeNull();
    expect((await stripe.customers.listPaymentMethods(customer)).data).toEqual([]);
    expect((await stripe.paymentMethods.retrieve(card)).customer).toBeNull();
  });

  it('the card of a subscription belongs to its customer and can be changed and removed', async () => {
    const [price] = (await stripe.prices.list({ lookup_keys: ['standard'] })).data;
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: price?.id as string, quantity: 1 }],
      customer_email: 'owner@example.test',
      billing_address_collection: 'required',
      success_url: 'https://app.erp.test/done',
    });
    await mock.pay(session.id);
    const done = await stripe.checkout.sessions.retrieve(session.id);
    const customer = done.customer as string;
    const subId = done.subscription as string;
    const card = (await stripe.subscriptions.retrieve(subId)).default_payment_method as string;
    expect((await readCustomer(customer)).invoice_settings.default_payment_method).toBeNull();
    expect((await stripe.customers.listPaymentMethods(customer)).data.map((c) => c.id)).toEqual([
      card,
    ]);
    const invoice = await open(customer, [1_000]);
    const paid = await stripe.invoices.pay(invoice.id as string, { payment_method: card });
    expect(paid.status).toBe('paid');

    const next = await control<Stripe.PaymentMethod>(`/mock/customers/${customer}/cards`, {
      default: 'none',
    });
    const n = sent.length;
    const sub = await stripe.subscriptions.update(subId, { default_payment_method: next.id });
    expect(sub.default_payment_method).toBe(next.id);
    expect(sent.slice(n).map((e) => [e.type, e.data.previous_attributes])).toEqual([
      ['customer.subscription.updated', { default_payment_method: card }],
    ]);
    await control(`/mock/customers/${customer}/cards/remove`);
    expect((await stripe.subscriptions.retrieve(subId)).default_payment_method).toBeNull();
    expect((await stripe.customers.listPaymentMethods(customer)).data).toEqual([]);
  });
});

describe('stand-in invoices: refusals', () => {
  const INVALID = [400, 'invalid_request_error', undefined];

  it('refuses to pay a paid or voided invoice or a draft, and to void a paid one or a draft', async () => {
    const { id: customer } = await customerWith();
    const n = sent.length;
    const paid = (await open(customer, [1_000])).id as string;
    await stripe.invoices.pay(paid);
    const gone = (await open(customer, [1_000])).id as string;
    await stripe.invoices.voidInvoice(gone);
    const early = await draft(customer, [1_000]);
    for (const id of [paid, gone, early]) {
      expect(await refused(stripe.invoices.pay(id))).toEqual(INVALID);
      expect(await refused(stripe.invoices.voidInvoice(id))).toEqual(INVALID);
    }
    for (const id of [paid, gone]) {
      expect(await refused(stripe.invoices.finalizeInvoice(id))).toEqual(INVALID);
      expect(await refused(stripe.invoices.del(id))).toEqual(INVALID);
    }
    expect((await stripe.invoicePayments.list({ invoice: paid })).data).toHaveLength(1);
    expect(sent.slice(n).map((e) => e.type)).toEqual(['invoice.paid', 'invoice.voided']);
  });

  it('refuses to edit a finalised invoice, but for its texts and metadata', async () => {
    const { id: customer } = await customerWith();
    const id = await draft(customer, [1_000]);
    const edited = await stripe.invoices.update(id, { footer: 'New', metadata: { a: '1' } });
    expect(edited).toMatchObject({ footer: 'New', metadata: { a: '1' } });
    await stripe.invoices.finalizeInvoice(id);
    const locked = [400, 'invalid_request_error', 'invoice_not_editable'];
    const item = { customer, invoice: id, amount: 100, currency: 'eur' };
    expect(await refused(stripe.invoiceItems.create(item))).toEqual(locked);
    expect(await refused(stripe.invoices.update(id, TAXED))).toEqual(locked);
    expect((await stripe.invoices.update(id, { footer: 'Newer' })).footer).toBe('Newer');
    await stripe.invoices.pay(id);
    expect(await refused(stripe.invoices.update(id, { footer: 'Late' }))).toEqual(locked);
    const noted = await stripe.invoices.update(id, { metadata: { a: '', b: '2' } });
    expect(noted.metadata).toEqual({ b: '2' });
    expect(noted.total).toBe(1_000);
  });

  it('a declined card leaves the invoice open; the next payment goes through', async () => {
    const { id: customer } = await customerWith();
    const id = (await open(customer, [1_000])).id as string;
    await control(`/mock/customers/${customer}/next-payment`, {
      fail: 'card_declined',
      decline_code: 'insufficient_funds',
    });
    const n = sent.length;
    const error = await refusal(stripe.invoices.pay(id));
    expect(error.type).toBe('StripeCardError');
    expect([error.statusCode, error.rawType, error.code, error.decline_code]).toEqual([
      402,
      'card_error',
      'card_declined',
      'insufficient_funds',
    ]);
    expect(await stripe.invoices.retrieve(id)).toMatchObject({
      status: 'open',
      attempted: true,
      attempt_count: 1,
      amount_remaining: 1_000,
    });
    expect((await stripe.invoicePayments.list({ invoice: id })).data[0]?.status).toBe('open');
    expect((await stripe.invoices.pay(id)).status).toBe('paid');
    expect(sent.slice(n).map((e) => e.type)).toEqual(['invoice.payment_failed', 'invoice.paid']);
  });

  it('a payment that needs the customer asks again until the customer has paid', async () => {
    const { id: customer, card } = await customerWith();
    const id = (await open(customer, [1_000])).id as string;
    await control(`/mock/customers/${customer}/next-payment`, { confirm: true });
    const n = sent.length;
    const asks = [402, 'card_error', 'invoice_payment_intent_requires_action'];
    expect(await refused(stripe.invoices.pay(id, { payment_method: card }))).toEqual(asks);
    expect(sent.slice(n).map((e) => [e.type, e.data.object.id, e.data.object.status])).toEqual([
      ['invoice.payment_action_required', id, 'open'],
      ['invoice.payment_failed', id, 'open'],
    ]);
    expect(await refused(stripe.invoices.pay(id, { payment_method: card }))).toEqual(asks);
    const paid = await control<Stripe.Invoice>(`/mock/invoices/${id}/pay`);
    expect(paid).toMatchObject({ id, status: 'paid', amount_paid: 1_000 });
    expect(sent.at(-1)?.type).toBe('invoice.paid');
    expect((await stripe.invoicePayments.list({ invoice: id })).data[0]?.status).toBe('paid');
    expect((await raw(`/mock/invoices/${id}/pay`, {})).status).toBe(400);
  });

  it('the payment intent of a payment tells how its last try ended', async () => {
    const { id: customer } = await customerWith();
    const id = (await open(customer, [1_000])).id as string;
    const next = (how: unknown) => control(`/mock/customers/${customer}/next-payment`, how);
    const intent = async () => {
      const expand = ['data.payment.payment_intent'];
      const { data } = await stripe.invoicePayments.list({ invoice: id, expand });
      return data[0]?.payment.payment_intent;
    };
    await next({ confirm: true });
    await refused(stripe.invoices.pay(id));
    expect(await intent()).toMatchObject({ status: 'requires_action', last_payment_error: null });
    await next({ fail: 'card_declined', decline_code: 'authentication_required' });
    await refused(stripe.invoices.pay(id));
    expect(await intent()).toMatchObject({
      object: 'payment_intent',
      status: 'requires_payment_method',
      last_payment_error: { code: 'card_declined', decline_code: 'authentication_required' },
    });
    await stripe.invoices.pay(id);
    expect(await intent()).toMatchObject({ status: 'succeeded', last_payment_error: null });
    const other = stripe.invoicePayments.list({ invoice: id, expand: ['data.invoice'] });
    expect((await refusal(other)).param).toBe('expand');
  });

  it('refuses to pay without a card, or with the card of another customer', async () => {
    const without = await customerWith({ card: null });
    const other = await customerWith();
    const id = (await open(without.id, [1_000])).id as string;
    const n = sent.length;
    const missing = [400, 'invalid_request_error', 'resource_missing'];
    expect(await refused(stripe.invoices.pay(id))).toEqual(missing);
    expect(sent.slice(n).map((e) => e.type)).toEqual(['invoice.payment_failed']);
    expect(await refused(stripe.invoices.pay(id, { payment_method: other.card }))).toEqual(missing);
    expect((await stripe.invoices.retrieve(id)).status).toBe('open');
  });

  it('refuses unknown customers, invoices and parameters, and amounts that are no whole numbers', async () => {
    const { id: customer } = await customerWith();
    const invoice = await draft(customer, []);
    const missing = [400, 'invalid_request_error', 'resource_missing'];
    expect(await refused(stripe.invoices.create({ customer: 'cus_none' }))).toEqual(missing);
    expect((await refusal(stripe.invoices.create({}))).code).toBe('parameter_missing');
    expect((await refusal(stripe.invoices.pay('in_none'))).code).toBe('resource_missing');
    const item = { customer, invoice, currency: 'eur' };
    const items = stripe.invoiceItems;
    expect((await refusal(items.create({ ...item, amount: 1.5 }))).code).toBe(
      'parameter_invalid_integer',
    );
    expect(await refused(items.create({ ...item, amount: 1, currency: 'usd' }))).toEqual(INVALID);
    const stranger = await customerWith();
    expect(await refused(items.create({ ...item, amount: 1, customer: stranger.id }))).toEqual(
      INVALID,
    );
    const unsupported = stripe.invoices.create({ customer, days_until_due: 3 });
    expect((await refusal(unsupported)).code).toBe('parameter_unknown');
    expect((await stripe.invoices.retrieve(invoice)).lines.data).toEqual([]);
  });

  it('refuses control calls that are not understood', async () => {
    const { id } = await customerWith();
    for (const [path, body] of [
      ['/mock/clock', { now: 'soon' }],
      ['/mock/clock', {}],
      [`/mock/customers/${id}/next-payment`, { fail: 'no_such_code' }],
      [`/mock/customers/${id}/next-payment`, { fail: 'card_declined', confirm: true }],
      [`/mock/customers/${id}/cards`, { default: 'subscription' }],
      [`/mock/customers/${id}/cards/remove`, { payment_method: 'pm_none' }],
    ] as const) {
      expect((await raw(path, body)).status, `${path} ${JSON.stringify(body)}`).toBe(400);
    }
    expect((await fetch(`${mock.url}/mock/clock`)).status).toBe(405);
  });
});

describe('stand-in invoices: tax, balance, minimum', () => {
  it('taxes the lines together, shares the tax out, and leaves an inclusive amount as it is', async () => {
    const { id: customer } = await customerWith();
    // 25 % of 2 + 2 + 2 is 1.5, rounded half up once: 2, not three times 1.
    const small = await stripe.invoices.retrieve(await draft(customer, [2, 2, 2], TAXED));
    expect([small.subtotal, small.total, small.total_excluding_tax]).toEqual([6, 8, 6]);
    const shares = small.lines.data.map((l) => l.taxes?.[0]?.amount as number);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(2);
    expect(small.total_taxes).toMatchObject([
      { amount: 2, tax_behavior: 'exclusive', taxable_amount: 6 },
    ]);

    const invoice = await stripe.invoices.create({ customer, currency: 'eur', ...TAXED });
    await stripe.invoiceItems.create({
      customer,
      invoice: invoice.id,
      amount: 1_250,
      currency: 'eur',
      tax_behavior: 'inclusive',
    });
    const done = await stripe.invoices.finalizeInvoice(invoice.id as string);
    expect([done.subtotal, done.total, done.total_excluding_tax]).toEqual([1_250, 1_250, 1_000]);
    expect(done.automatic_tax).toMatchObject({ enabled: true, status: 'complete' });
  });

  it('refuses to finalise without a usable address; the draft goes on once it is corrected', async () => {
    const places: [Stripe.AddressParam | null, boolean][] = [
      [null, false],
      [{ country: 'US' }, false],
      [{ country: 'US', state: 'OR' }, false],
      [{ country: 'US', postal_code: '97712' }, true],
      [{ country: 'CA' }, false],
      [{ country: 'CA', state: 'BC' }, true],
      [{ country: 'XX', postal_code: '1' }, false],
      [{ postal_code: '111 51' }, false],
      [{ country: 'ES' }, true],
    ];
    for (const [address, usable] of places) {
      const { id: customer } = await customerWith({ address });
      const id = await draft(customer, [1_000], TAXED);
      const call = stripe.invoices.finalizeInvoice(id);
      const label = JSON.stringify(address);
      if (usable) expect((await call).total, label).toBe(1_250);
      else {
        expect(await refused(call), label).toEqual([
          400,
          'invalid_request_error',
          'customer_tax_location_invalid',
        ]);
      }
    }
    const { id: customer } = await customerWith({ address: null });
    const id = await draft(customer, [1_000], TAXED);
    await refusal(stripe.invoices.finalizeInvoice(id));
    expect(await stripe.invoices.retrieve(id)).toMatchObject({
      status: 'draft',
      number: null,
      automatic_tax: { status: 'requires_location_inputs' },
      last_finalization_error: { code: 'customer_tax_location_invalid' },
    });
    await stripe.customers.update(customer, { address: SWEDEN });
    const done = await stripe.invoices.finalizeInvoice(id);
    expect(done).toMatchObject({ status: 'open', total: 1_250, last_finalization_error: null });
    // Fixed from now on: a later address does not change the invoice.
    await stripe.customers.update(customer, { address: { country: 'ES' } });
    expect((await stripe.invoices.retrieve(id)).customer_address?.country).toBe('SE');
  });

  it('without automatic tax no address is needed', async () => {
    const { id: customer } = await customerWith({ address: null });
    expect(await open(customer, [1_000])).toMatchObject({ status: 'open', total: 1_000 });
  });

  it('uses a credit balance first: in part, and for the whole invoice', async () => {
    const { id: customer } = await customerWith({ balance: -1_300 });
    const part = await open(customer, [1_000]);
    expect(part).toMatchObject({
      status: 'paid',
      amount_due: 0,
      amount_paid: 0,
      starting_balance: -1_300,
      ending_balance: -300,
    });
    expect((await stripe.invoicePayments.list({ invoice: part.id })).data).toEqual([]);
    const rest = await open(customer, [1_000]);
    expect(rest).toMatchObject({
      status: 'open',
      amount_due: 700,
      starting_balance: -300,
      ending_balance: 0,
    });
    expect(await stripe.invoices.pay(rest.id as string)).toMatchObject({ amount_paid: 700 });
    const [payment] = (await stripe.invoicePayments.list({ invoice: rest.id })).data;
    expect(payment?.amount_paid).toBe(700);
    expect((await readCustomer(customer)).balance).toBe(0);
    expect(await balances(customer)).toEqual([
      ['adjustment', -1_300],
      ['applied_to_invoice', 1_000],
      ['applied_to_invoice', 300],
    ]);
  });

  it('marks an amount due under the minimum as paid without a payment and makes it a debit', async () => {
    const { id: customer } = await customerWith();
    const n = sent.length;
    const small = await open(customer, [49]);
    expect(small).toMatchObject({
      status: 'paid',
      total: 49,
      amount_due: 0,
      amount_paid: 0,
      starting_balance: 0,
      ending_balance: 49,
    });
    expect((await stripe.invoicePayments.list({ invoice: small.id })).data).toEqual([]);
    expect(sent.slice(n).map((e) => [e.type, e.data.object.id])).toEqual([
      ['invoice.paid', small.id],
    ]);
    expect((await readCustomer(customer)).balance).toBe(49);
    expect(await balances(customer)).toEqual([['invoice_too_small', 49]]);
    // The debit is paid with the next invoice.
    expect(await open(customer, [1_000])).toMatchObject({
      status: 'open',
      amount_due: 1_049,
      starting_balance: 49,
      ending_balance: 0,
    });
    expect(await open(customer, [50])).toMatchObject({ status: 'open', amount_due: 50 });
  });

  it('does the same when a credit covers all but such an amount', async () => {
    const { id: customer } = await customerWith({ balance: -970 });
    const invoice = await open(customer, [1_000]);
    expect(invoice).toMatchObject({
      status: 'paid',
      total: 1_000,
      amount_due: 0,
      amount_paid: 0,
      starting_balance: -970,
      ending_balance: 30,
    });
    expect((await stripe.invoicePayments.list({ invoice: invoice.id })).data).toEqual([]);
    expect(await balances(customer)).toEqual([
      ['adjustment', -970],
      ['applied_to_invoice', 970],
      ['invoice_too_small', 30],
    ]);
  });

  it('has the minimum of each currency, and an empty invoice is paid at once', async () => {
    const { id: customer } = await customerWith();
    const under = await open(customer, [299], { currency: 'sek' });
    expect(under.status).toBe('paid');
    // The debit of 299 is in SEK now, and that is the customer's currency.
    const over = await open(customer, [1], { currency: 'sek' });
    expect(over).toMatchObject({ status: 'open', amount_due: 300 });
    expect(await open(customer, [])).toMatchObject({ status: 'paid', total: 0 });
  });

  it('leaves the balance of another currency alone', async () => {
    const { id: customer } = await customerWith({ balance: -5_000, currency: 'eur' });
    const invoice = await open(customer, [1_000], { currency: 'usd' });
    expect(invoice).toMatchObject({ status: 'open', amount_due: 1_000, starting_balance: 0 });
    expect(await open(customer, [20], { currency: 'usd' })).toMatchObject({ ending_balance: 20 });
    expect(await open(customer, [100], { currency: 'usd' })).toMatchObject({ amount_due: 120 });
    expect((await readCustomer(customer)).balance).toBe(-5_000);
  });

  it('gives the used credit back when the invoice is voided', async () => {
    const { id: customer } = await customerWith({ balance: -300 });
    const invoice = await open(customer, [1_000]);
    expect((await readCustomer(customer)).balance).toBe(0);
    await stripe.invoices.voidInvoice(invoice.id as string);
    expect((await readCustomer(customer)).balance).toBe(-300);
    expect((await balances(customer)).at(-1)).toEqual(['unapplied_from_invoice', -300]);
  });
});

describe('stand-in: idempotency and clock', () => {
  const MISMATCH = [400, 'idempotency_error', undefined];

  it('replays the first answer of a key and refuses other parameters or another route', async () => {
    const { id: customer } = await customerWith();
    const params = { customer, currency: 'eur' };
    const key = { idempotencyKey: `${customer}:draft` };
    const first = await stripe.invoices.create(params, key);
    const again = await stripe.invoices.create(params, key);
    expect(again.id).toBe(first.id);
    expect((await stripe.invoices.list({ customer })).data).toHaveLength(1);
    expect(await refused(stripe.invoices.create({ ...params, footer: 'x' }, key))).toEqual(
      MISMATCH,
    );
    expect(await refused(stripe.invoices.finalizeInvoice(first.id as string, {}, key))).toEqual(
      MISMATCH,
    );

    const line = { customer, invoice: first.id, amount: 500, currency: 'eur' };
    const lineKey = { idempotencyKey: `${first.id}:line` };
    const item = await stripe.invoiceItems.create(line, lineKey);
    expect((await stripe.invoiceItems.create(line, lineKey)).id).toBe(item.id);
    expect((await stripe.invoices.retrieve(first.id as string)).total).toBe(500);
  });

  it('pays once under one key, and replays the answer without a second event', async () => {
    const { id: customer } = await customerWith();
    const id = (await open(customer, [1_000])).id as string;
    const n = sent.length;
    const key = { idempotencyKey: `${id}:pay` };
    const answers = await Promise.all([1, 2, 3].map(() => stripe.invoices.pay(id, {}, key)));
    expect(answers.map((a) => a.status)).toEqual(['paid', 'paid', 'paid']);
    expect(sent.slice(n).map((e) => e.type)).toEqual(['invoice.paid']);
    expect(await refused(stripe.invoices.pay(id))).toEqual([
      400,
      'invalid_request_error',
      undefined,
    ]);
  });

  it('a deleted draft: its key still replays it, and a new key makes another', async () => {
    const { id: customer } = await customerWith();
    const params = { customer, currency: 'eur' };
    const key = { idempotencyKey: `${customer}:draft:1` };
    const first = await stripe.invoices.create(params, key);
    await stripe.invoices.del(first.id as string);
    const replayed = await stripe.invoices.create(params, key);
    expect([replayed.id, replayed.status]).toEqual([first.id, 'draft']);
    expect((await refusal(stripe.invoices.retrieve(first.id as string))).code).toBe(
      'resource_missing',
    );
    const other = await stripe.invoices.create(params, { idempotencyKey: `${customer}:draft:2` });
    expect(other.id).not.toBe(first.id);
  });

  it('replays a declined payment under its key and tries afresh under another', async () => {
    const { id: customer } = await customerWith();
    const id = (await open(customer, [1_000])).id as string;
    await control(`/mock/customers/${customer}/next-payment`, { fail: 'card_declined' });
    const n = sent.length;
    for (let i = 0; i < 2; i++) {
      const error = await refusal(stripe.invoices.pay(id, {}, { idempotencyKey: `${id}:pay:1` }));
      expect(error.type).toBe('StripeCardError');
      expect([error.statusCode, error.code, error.decline_code]).toEqual([
        402,
        'card_declined',
        'generic_decline',
      ]);
    }
    expect(sent.slice(n)).toHaveLength(1);
    const paid = await stripe.invoices.pay(id, {}, { idempotencyKey: `${id}:pay:2` });
    expect(paid.status).toBe('paid');
    // The first key still answers what it first answered.
    const late = stripe.invoices.pay(id, {}, { idempotencyKey: `${id}:pay:1` });
    expect((await refusal(late)).code).toBe('card_declined');
  });

  it('replays a refused finalisation under its key and tries afresh under another', async () => {
    const { id: customer } = await customerWith({ address: null });
    const id = await draft(customer, [1_000], TAXED);
    const finalize = (key: string) =>
      stripe.invoices.finalizeInvoice(id, {}, { idempotencyKey: `${id}:${key}` });
    expect((await refusal(finalize('1'))).code).toBe('customer_tax_location_invalid');
    await stripe.customers.update(customer, { address: SWEDEN });
    expect((await refusal(finalize('1'))).code).toBe('customer_tax_location_invalid');
    expect((await stripe.invoices.retrieve(id)).status).toBe('draft');
    expect((await finalize('2')).status).toBe('open');
  });

  it('does not save refused parameters: the key can be used for the corrected request', async () => {
    const { id: customer } = await customerWith();
    const key = { idempotencyKey: `${customer}:params` };
    const invoice = await draft(customer, []);
    const line = { customer, invoice, currency: 'eur' };
    const wrong = stripe.invoiceItems.create({ ...line, amount: 0.5 }, key);
    expect((await refusal(wrong)).code).toBe('parameter_invalid_integer');
    expect((await stripe.invoiceItems.create({ ...line, amount: 5 }, key)).amount).toBe(5);
  });

  it('keeps a key for 24 hours of its own clock and then forgets it, on the old routes too', async () => {
    const start = 1_900_000_000;
    await setClock(start);
    const { id: customer } = await customerWith();
    const key = { idempotencyKey: `${customer}:day` };
    const params = { customer, currency: 'eur' };
    const credit = () =>
      stripe.customers.createBalanceTransaction(
        customer,
        { amount: -100, currency: 'eur' },
        { idempotencyKey: `${customer}:credit` },
      );
    const first = await stripe.invoices.create(params, key);
    const given = await credit();
    await setClock(start + DAY - 1);
    expect((await stripe.invoices.create(params, key)).id).toBe(first.id);
    expect((await credit()).id).toBe(given.id);
    await setClock(start + DAY);
    // A forgotten key is a new one, whatever it was used for.
    const second = await stripe.invoices.create({ ...params, footer: 'x' }, key);
    expect(second.id).not.toBe(first.id);
    expect((await credit()).id).not.toBe(given.id);
    expect((await readCustomer(customer)).balance).toBe(-200);
  });

  it('the old routes save no error: the same key is tried again', async () => {
    const { id: customer } = await customerWith({ balance: -100 });
    const key = { idempotencyKey: `${customer}:old` };
    const give = (currency: string) =>
      stripe.customers.createBalanceTransaction(customer, { amount: -1, currency }, key);
    expect((await refusal(give('usd'))).statusCode).toBe(400);
    expect((await give('eur')).amount).toBe(-1);
  });

  it('every created follows the clock, the webhook signature the real time', async () => {
    const at = 1_950_000_000;
    expect(await setClock(at)).toEqual({ clock: at, now: at });
    const { id: customer, card } = await customerWith({ balance: -10 });
    const n = sent.length;
    const invoice = await open(customer, [1_000]);
    const paid = await stripe.invoices.pay(invoice.id as string);
    const [payment] = (await stripe.invoicePayments.list({ invoice: invoice.id })).data;
    const [entry] = (await stripe.customers.listBalanceTransactions(customer)).data;
    expect([
      (await readCustomer(customer)).created,
      (await stripe.paymentMethods.retrieve(card)).created,
      invoice.created,
      invoice.status_transitions.finalized_at,
      paid.status_transitions.paid_at,
      payment?.created,
      entry?.created,
      sent[n]?.created,
    ]).toEqual(Array(8).fill(at));
    const signed = Number(/^t=(\d+),/.exec(signatures[n] ?? '')?.[1]);
    expect(Math.abs(signed - Date.now() / 1000)).toBeLessThan(60);
    await setClock(null);
    const real = await stripe.invoices.create({ customer });
    expect(Math.abs(real.created - Date.now() / 1000)).toBeLessThan(60);
  });
});
