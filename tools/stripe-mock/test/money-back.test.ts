// The stand-in's money that goes back (TADYS05b): credit notes, refunds, disputes, how its events are
// delivered and its own ledger, through the product's own Stripe client.
import type Stripe from 'stripe';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createStripeClient } from '../../../packages/server/src/billing/index.ts';
import { startStripeMock } from '../server.mjs';

type Mock = Awaited<ReturnType<typeof startStripeMock>>;
interface Sent {
  id: string;
  type: string;
  created: number;
  data: { object: Record<string, unknown> };
}

let mock: Mock;
let stripe: Stripe;
const sent: Sent[] = [];
const signatures: string[] = [];
const DAY = 86_400;
const SWEDEN = { country: 'SE', postal_code: '111 51', city: 'Stockholm', line1: 'Gatan 1' };
const REFUSED = 'invalid_request_error';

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
  await control('/mock/events', { mode: 'deliver' });
  await control('/mock/events/release');
});
afterAll(async () => {
  await mock.close();
});

async function post(path: string, body: unknown): Promise<Response> {
  return fetch(`${mock.url}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
async function control<T = Record<string, unknown>>(path: string, body: unknown = {}): Promise<T> {
  const res = await post(path, body);
  expect(res.status, path).toBe(200);
  return (await res.json()) as T;
}
/** The message a control call is refused with. */
async function controlRefused(path: string, body: unknown = {}): Promise<string> {
  const res = await post(path, body);
  expect(res.status, path).toBe(400);
  return ((await res.json()) as { error: { message: string } }).error.message;
}
async function read<T>(path: string): Promise<T> {
  const res = await fetch(`${mock.url}${path}`);
  expect(res.status, path).toBe(200);
  return (await res.json()) as T;
}

/** Status, type and code of the error a call is refused with; a call that succeeds fails the test. */
async function refused(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    const { statusCode, rawType, code } = error as Stripe.errors.StripeError;
    if (rawType) return [statusCode, rawType, code];
    throw error;
  }
  throw new Error('expected a refusal of Stripe');
}

interface Paid {
  customer: string;
  invoice: string;
  intent: string;
  /** Ids of the lines, media first. */
  lines: string[];
}
interface Made {
  balance?: number;
  currency?: string;
  chargeId?: string;
}
/** A paid invoice with a line per amount, 25 % tax on top: media, then the fee. */
async function paidInvoice(amounts: number[], made: Made = {}): Promise<Paid> {
  const { balance, currency = 'eur', chargeId } = made;
  const { id: customer } = await stripe.customers.create({ address: SWEDEN });
  if (balance)
    await stripe.customers.createBalanceTransaction(customer, { amount: balance, currency });
  await control(`/mock/customers/${customer}/cards`);
  const invoice = await openInvoice(customer, amounts, currency, chargeId);
  if (invoice.status !== 'paid') await stripe.invoices.pay(invoice.id as string);
  return facts(customer, invoice);
}
async function openInvoice(
  customer: string,
  amounts: number[],
  currency: string,
  chargeId?: string,
) {
  const { id } = await stripe.invoices.create({
    customer,
    currency,
    automatic_tax: { enabled: true },
    metadata: { kind: 'advertising_funds', ...(chargeId && { chargeId }) },
  });
  for (const [i, amount] of amounts.entries()) {
    await stripe.invoiceItems.create({
      customer,
      invoice: id,
      amount,
      currency,
      tax_behavior: 'exclusive',
      metadata: { part: i === 0 ? 'advertising' : 'fee' },
    });
  }
  return stripe.invoices.finalizeInvoice(id as string);
}
async function facts(customer: string, invoice: Stripe.Invoice): Promise<Paid> {
  const id = invoice.id as string;
  const [payment] = (await stripe.invoicePayments.list({ invoice: id, status: 'paid' })).data;
  return {
    customer,
    invoice: id,
    intent: (payment?.payment.payment_intent as string) ?? '',
    lines: invoice.lines.data.map((line) => line.id),
  };
}
const noteLines = (paid: Paid, amounts: number[]): Stripe.CreditNoteCreateParams.Line[] =>
  amounts.map((amount, i) => ({
    type: 'invoice_line_item',
    invoice_line_item: paid.lines[i] as string,
    amount,
  }));
const balanceOf = async (customer: string) =>
  ((await stripe.customers.retrieve(customer)) as Stripe.Customer).balance;
const refundsOf = async (paid: Paid) =>
  (await stripe.refunds.list({ payment_intent: paid.intent })).data;
/** Type and object of every event since `from`. */
const since = (from: number) => sent.slice(from).map((e) => [e.type, e.data.object.id]);
const typesSince = (from: number) => sent.slice(from).map((e) => e.type);

const refundControl = (id: string, act: string, body: unknown = {}) =>
  control<Stripe.Refund>(`/mock/refunds/${id}/${act}`, body);
const dispute = (paid: Paid, body: unknown = {}) =>
  control<Stripe.Dispute>(`/mock/invoices/${paid.invoice}/dispute`, body);
const decide = (id: string, act: string) => control<Stripe.Dispute>(`/mock/disputes/${id}/${act}`);
const holdNext = (paid: Paid, pending = 'insufficient_funds') =>
  control(`/mock/customers/${paid.customer}/next-refund`, { pending });
/** A credit note over the whole of `paid`, all of it to the card. */
async function creditAll(paid: Paid, amounts: number[], options: Stripe.RequestOptions = {}) {
  const ask = { invoice: paid.invoice, lines: noteLines(paid, amounts) };
  const { total } = await stripe.creditNotes.preview(ask);
  return stripe.creditNotes.create(
    { ...ask, refund_amount: total, metadata: { refundId: 'r1' } },
    options,
  );
}
const refundIdOf = (note: Stripe.CreditNote) => note.refunds[0]?.refund as string;

describe('stand-in credit notes', () => {
  it('a part of both lines: the preview gives its tax, the note refunds it and is found', async () => {
    const paid = await paidInvoice([10_000, 1_500]);
    const n = sent.length;
    const ask = { invoice: paid.invoice, lines: noteLines(paid, [5_001, 750]) };
    const preview = await stripe.creditNotes.preview(ask);
    // 25 % of 5,751 is 1,437.75.
    expect(preview).toMatchObject({
      object: 'credit_note',
      subtotal: 5_751,
      total: 7_189,
      amount: 7_189,
      total_excluding_tax: 5_751,
      post_payment_amount: 7_189,
      pre_payment_amount: 0,
      refunds: [],
      customer_balance_transaction: null,
    });
    expect(preview.total_taxes?.map((t) => [t.amount, t.taxable_amount, t.tax_behavior])).toEqual([
      [1_438, 5_751, 'exclusive'],
    ]);
    // Nothing was made.
    expect((await stripe.creditNotes.list({ invoice: paid.invoice })).data).toEqual([]);
    expect(await refundsOf(paid)).toEqual([]);
    expect(sent).toHaveLength(n);

    const metadata = { kind: 'advertising_funds', refundId: 'r1' };
    const note = await stripe.creditNotes.create({ ...ask, refund_amount: 7_189, metadata });
    expect(note).toMatchObject({
      invoice: paid.invoice,
      customer: paid.customer,
      currency: 'eur',
      total: 7_189,
      status: 'issued',
      type: 'post_payment',
      metadata,
    });
    expect(
      note.lines.data.map((l) => [l.type, l.invoice_line_item, l.amount, l.taxes?.[0]?.amount]),
    ).toEqual([
      ['invoice_line_item', paid.lines[0], 5_001, 1_250],
      ['invoice_line_item', paid.lines[1], 750, 188],
    ]);
    expect(note.refunds).toEqual([
      {
        amount_refunded: 7_189,
        payment_record_refund: null,
        refund: refundIdOf(note),
        type: 'refund',
      },
    ]);
    const [refund] = await refundsOf(paid);
    // The refund itself has none of our metadata: it is known by its credit note.
    expect(refund).toMatchObject({
      id: refundIdOf(note),
      amount: 7_189,
      status: 'succeeded',
      metadata: {},
    });
    expect((await stripe.creditNotes.list({ invoice: paid.invoice })).data).toEqual([note]);
    const invoice = await stripe.invoices.retrieve(paid.invoice);
    expect(invoice).toMatchObject({
      status: 'paid',
      total: 14_375,
      amount_paid: 14_375,
      post_payment_credit_notes_amount: 7_189,
    });
    expect(since(n)).toEqual([
      ['credit_note.created', note.id],
      ['refund.created', refund?.id],
    ]);
  });

  it('notes over the whole invoice give back its total to the unit, newest first in the list', async () => {
    // 25 % of 111 is 28; of the parts 36, 37 and 38 it is 9, 9 and 10 only when added up.
    const paid = await paidInvoice([100, 11]);
    const made: string[] = [];
    let back = 0;
    for (const amounts of [
      [33, 3],
      [33, 4],
      [34, 4],
    ]) {
      const note = await creditAll(paid, amounts);
      made.unshift(note.id);
      back += note.total;
    }
    const invoice = await stripe.invoices.retrieve(paid.invoice);
    expect(back).toBe(invoice.total);
    expect(invoice.total).toBe(139);
    const seen: string[] = [];
    for await (const note of stripe.creditNotes.list({ invoice: paid.invoice, limit: 2 }))
      seen.push(note.id);
    expect(seen).toEqual(made);
  });

  it('refuses a second note above the rest, also when the refund of the first failed', async () => {
    const paid = await paidInvoice([10_000, 1_500]);
    const first = await creditAll(paid, [6_000, 900]);
    const ask = (amounts: number[]) => ({
      invoice: paid.invoice,
      lines: noteLines(paid, amounts),
    });
    const above = [400, REFUSED, undefined];
    expect(await refused(stripe.creditNotes.preview(ask([4_001, 600])))).toEqual(above);
    await refundControl(refundIdOf(first), 'fail', { reason: 'expired_or_canceled_card' });
    // The money is there again, the invoice's amount is not.
    expect(await refused(stripe.creditNotes.preview(ask([4_001, 600])))).toEqual(above);
    expect(
      await refused(stripe.creditNotes.create({ ...ask([4_000, 601]), refund_amount: 5_751 })),
    ).toEqual(above);
    expect((await creditAll(paid, [4_000, 600])).total).toBe(5_750);
  });

  it('refunds made without a credit note lower what can be credited, unless they failed', async () => {
    const paid = await paidInvoice([10_000]);
    const outside = await stripe.refunds.create({ payment_intent: paid.intent, amount: 2_500 });
    const ask = (amount: number) => ({ invoice: paid.invoice, lines: noteLines(paid, [amount]) });
    expect((await stripe.creditNotes.preview(ask(8_000))).total).toBe(10_000);
    expect(await refused(stripe.creditNotes.preview(ask(8_001)))).toEqual([
      400,
      REFUSED,
      undefined,
    ]);
    await refundControl(outside.id, 'fail');
    expect((await stripe.creditNotes.preview(ask(10_000))).total).toBe(12_500);
    // So a failed refund that is tried again without a note counts twice: in the note, in the refund.
    const note = await creditAll(paid, [4_000]);
    await refundControl(refundIdOf(note), 'fail');
    await stripe.refunds.create({ payment_intent: paid.intent, amount: 5_000 });
    expect((await stripe.creditNotes.preview(ask(2_000))).total).toBe(2_500);
    expect(await refused(stripe.creditNotes.preview(ask(2_001)))).toEqual([
      400,
      REFUSED,
      undefined,
    ]);
  });

  it('refuses parts that do not add up, and more to the card than it paid', async () => {
    // Total 1,250, of which a credit of 500 paid a part.
    const paid = await paidInvoice([1_000], { balance: -500 });
    const ask = { invoice: paid.invoice, lines: noteLines(paid, [1_000]) };
    const wrong: Partial<Stripe.CreditNoteCreateParams>[] = [
      {},
      { refund_amount: 750 },
      { refund_amount: 750, credit_amount: 499 },
      { refund_amount: 751, credit_amount: 499 },
      { refund_amount: 1_250 },
    ];
    for (const parts of wrong) {
      expect(await refused(stripe.creditNotes.create({ ...ask, ...parts }))).toEqual([
        400,
        REFUSED,
        undefined,
      ]);
    }
    expect((await stripe.creditNotes.list({ invoice: paid.invoice })).data).toEqual([]);
    expect(await balanceOf(paid.customer)).toBe(0);
    const parts = { refund_amount: 750, credit_amount: 500 };
    expect((await stripe.creditNotes.preview({ ...ask, ...parts })).total).toBe(1_250);
    const note = await stripe.creditNotes.create({ ...ask, ...parts });
    expect(note.refunds.map((r) => r.amount_refunded)).toEqual([750]);
    expect(await balanceOf(paid.customer)).toBe(-500);
  });

  it('puts the amount back on the balance when only the balance had paid', async () => {
    const paid = await paidInvoice([1_000], { balance: -2_000 });
    expect(paid.intent).toBe('');
    expect(await balanceOf(paid.customer)).toBe(-750);
    const n = sent.length;
    const ask = { invoice: paid.invoice, lines: noteLines(paid, [1_000]) };
    expect(await refused(stripe.creditNotes.create({ ...ask, refund_amount: 1_250 }))).toEqual([
      400,
      REFUSED,
      undefined,
    ]);
    const note = await stripe.creditNotes.create({ ...ask, credit_amount: 1_250 });
    expect(await balanceOf(paid.customer)).toBe(-2_000);
    const [entry] = (await stripe.customers.listBalanceTransactions(paid.customer)).data;
    expect(entry).toMatchObject({
      id: note.customer_balance_transaction,
      type: 'credit_note',
      amount: -1_250,
      ending_balance: -2_000,
      credit_note: note.id,
      invoice: paid.invoice,
    });
    expect(typesSince(n)).toEqual(['credit_note.created']);
  });

  it('brings the balance back where an invoice too small to charge took it', async () => {
    // Total 1,000 with a credit of 970: marked paid, a debit of 30 is left (contract section 7).
    const paid = await paidInvoice([800], { balance: -970 });
    expect(await balanceOf(paid.customer)).toBe(30);
    await stripe.creditNotes.create({
      invoice: paid.invoice,
      lines: noteLines(paid, [800]),
      credit_amount: 1_000,
    });
    expect(await balanceOf(paid.customer)).toBe(-970);
  });

  it('refuses unknown or wrong lines, empty notes, and invoices that are not paid', async () => {
    const paid = await paidInvoice([10_000, 1_500]);
    const other = await paidInvoice([10_000, 1_500]);
    const preview = (invoice: string, lines: Stripe.CreditNoteCreateParams.Line[]) =>
      refused(stripe.creditNotes.preview({ invoice, lines }));
    const plain = [400, REFUSED, undefined];
    const gone = [400, REFUSED, 'resource_missing'];
    expect(await preview(paid.invoice, noteLines(other, [1, 1]))).toEqual(gone);
    expect(await preview('in_none', noteLines(paid, [1]))).toEqual(gone);
    expect(await preview(paid.invoice, noteLines(paid, [10_001]))).toEqual(plain);
    expect(await preview(paid.invoice, noteLines(paid, [-1]))).toEqual(plain);
    expect(await preview(paid.invoice, noteLines(paid, [0, 0]))).toEqual(plain);
    const twice = [...noteLines(paid, [6_000]), ...noteLines(paid, [6_000])];
    expect(await preview(paid.invoice, twice)).toEqual(plain);
    const [line] = noteLines(paid, [1]);
    expect(await preview(paid.invoice, [{ ...line, type: 'custom_line_item' }])).toEqual(plain);
    const none = { invoice: paid.invoice };
    expect(await refused(stripe.creditNotes.create(none))).toEqual([
      400,
      REFUSED,
      'parameter_missing',
    ]);
    // What the stand-in does not act on is refused, never ignored.
    const outOfBand = { ...none, lines: noteLines(paid, [1_000]), out_of_band_amount: 1_250 };
    expect((await refused(stripe.creditNotes.create(outOfBand)))[2]).toBe('parameter_unknown');

    const open = await openInvoice(paid.customer, [1_000], 'eur');
    const ofOpen = await facts(paid.customer, open);
    expect(await preview(ofOpen.invoice, noteLines(ofOpen, [1_000]))).toEqual(plain);
  });

  it('credits a negative line down to its amount, and an untaxed invoice without tax', async () => {
    const paid = await paidInvoice([10_000, -4_000]);
    expect(await refused(creditAll(paid, [10_000, -4_001]))).toEqual([400, REFUSED, undefined]);
    // Without the negative line it would be above the invoice.
    expect(await refused(creditAll(paid, [10_000]))).toEqual([400, REFUSED, undefined]);
    expect((await creditAll(paid, [10_000, -4_000])).total).toBe(7_500);

    const { id: invoice } = await stripe.invoices.create({
      customer: paid.customer,
      currency: 'eur',
    });
    await stripe.invoiceItems.create({
      customer: paid.customer,
      invoice,
      amount: 900,
      currency: 'eur',
    });
    await stripe.invoices.finalizeInvoice(invoice as string);
    const untaxed = await facts(paid.customer, await stripe.invoices.pay(invoice as string));
    expect(await creditAll(untaxed, [900])).toMatchObject({ total: 900, total_taxes: [] });
  });

  it('a key makes one note and one refund; a planned refusal comes once and stays under its key', async () => {
    const paid = await paidInvoice([10_000]);
    const next = `/mock/customers/${paid.customer}/next-credit-note`;
    await control(next, { refuse: 403, code: 'told_so', message: 'No.' });
    const key = (name: string) => ({ idempotencyKey: `${paid.invoice}:${name}` });
    expect(await refused(creditAll(paid, [4_000], key('1')))).toEqual([403, REFUSED, 'told_so']);
    expect(await refused(creditAll(paid, [4_000], key('1')))).toEqual([403, REFUSED, 'told_so']);
    const n = sent.length;
    const note = await creditAll(paid, [4_000], key('2'));
    expect((await creditAll(paid, [4_000], key('2'))).id).toBe(note.id);
    expect(await refundsOf(paid)).toHaveLength(1);
    expect(typesSince(n)).toEqual(['credit_note.created', 'refund.created']);

    await control(next, { refuse: 400 });
    expect(await control(next)).toEqual({ next: null });
    expect((await creditAll(paid, [1_000])).total).toBe(1_250);
    for (const wrong of [
      { refuse: 500 },
      { refuse: '400' },
      { code: 'x' },
      { pending: 'processing' },
    ])
      await controlRefused(next, wrong);
  });

  it('a credit note from the dashboard: all that is left, without our metadata', async () => {
    const paid = await paidInvoice([1_000], { balance: -500 });
    await creditAll(paid, [400]);
    const n = sent.length;
    const note = await control<Stripe.CreditNote>(`/mock/invoices/${paid.invoice}/credit-note`);
    // 750 were left of 1,250; the card had paid 750 and got 500 back.
    expect(note).toMatchObject({ total: 750, metadata: {} });
    expect(note.refunds.map((r) => r.amount_refunded)).toEqual([250]);
    expect(await balanceOf(paid.customer)).toBe(-500);
    expect(typesSince(n)).toEqual(['credit_note.created', 'refund.created']);
    await controlRefused(`/mock/invoices/${paid.invoice}/credit-note`);

    const second = await paidInvoice([1_000]);
    const part = await control<Stripe.CreditNote>(`/mock/invoices/${second.invoice}/credit-note`, {
      lines: noteLines(second, [100]),
      credit_amount: 125,
    });
    expect([part.total, part.refunds]).toEqual([125, []]);
  });
});

describe('stand-in refunds', () => {
  it('of a payment intent, in part and in whole, with metadata and a key; listed and read', async () => {
    const paid = await paidInvoice([10_000]);
    const n = sent.length;
    const ask = { payment_intent: paid.intent, amount: 5_000, metadata: { refundId: 'r1' } };
    const key = { idempotencyKey: `${paid.intent}:1` };
    const first = await stripe.refunds.create(ask, key);
    expect(first).toMatchObject({
      object: 'refund',
      amount: 5_000,
      currency: 'eur',
      payment_intent: paid.intent,
      metadata: { refundId: 'r1' },
      status: 'succeeded',
      reason: null,
    });
    expect((await stripe.refunds.create(ask, key)).id).toBe(first.id);
    expect((await refused(stripe.refunds.create({ ...ask, amount: 1 }, key)))[1]).toBe(
      'idempotency_error',
    );
    const rest = await stripe.refunds.create({
      payment_intent: paid.intent,
      reason: 'requested_by_customer',
    });
    expect([rest.amount, rest.reason]).toEqual([7_500, 'requested_by_customer']);
    expect(await refundsOf(paid)).toEqual([rest, first]);
    const seen: string[] = [];
    for await (const refund of stripe.refunds.list({ payment_intent: paid.intent, limit: 1 }))
      seen.push(refund.id);
    expect(seen).toEqual([rest.id, first.id]);
    expect(await stripe.refunds.retrieve(first.id)).toMatchObject(first);
    expect(since(n)).toEqual([
      ['refund.created', first.id],
      ['refund.created', rest.id],
    ]);
  });

  it('refuses more than is left, a payment refunded in full, not made or not known', async () => {
    const paid = await paidInvoice([10_000]);
    const refund = (amount?: number) =>
      refused(stripe.refunds.create({ payment_intent: paid.intent, ...(amount && { amount }) }));
    expect(await refund(12_501)).toEqual([400, REFUSED, undefined]);
    expect(await refund(-1)).toEqual([400, REFUSED, undefined]);
    // Also what a credit note sent back counts.
    await creditAll(paid, [4_000]);
    expect(await refund(7_501)).toEqual([400, REFUSED, undefined]);
    await stripe.refunds.create({ payment_intent: paid.intent });
    expect(await refund()).toEqual([400, REFUSED, 'charge_already_refunded']);

    const gone = [400, REFUSED, 'resource_missing'];
    expect(await refused(stripe.refunds.create({ payment_intent: 'pi_none' }))).toEqual(gone);
    expect(await refused(stripe.refunds.list({ payment_intent: 'pi_none' }))).toEqual(gone);
    expect(await refused(stripe.refunds.retrieve('re_none'))).toEqual([
      404,
      REFUSED,
      'resource_missing',
    ]);
    const open = await openInvoice(paid.customer, [1_000], 'eur');
    const [waiting] = (await stripe.invoicePayments.list({ invoice: open.id })).data;
    const intent = waiting?.payment.payment_intent as string;
    expect(await refused(stripe.refunds.create({ payment_intent: intent }))).toEqual([
      400,
      REFUSED,
      undefined,
    ]);
    expect((await stripe.refunds.list({ payment_intent: intent })).data).toEqual([]);
  });

  it('a held refund is pending, then succeeds; only the next one is held', async () => {
    const paid = await paidInvoice([10_000]);
    await holdNext(paid);
    const n = sent.length;
    const note = await creditAll(paid, [4_000]);
    const id = refundIdOf(note);
    expect(await stripe.refunds.retrieve(id)).toMatchObject({
      status: 'pending',
      pending_reason: 'insufficient_funds',
      balance_transaction: null,
    });
    // It is on its way: what it takes is not left.
    expect(
      await refused(stripe.refunds.create({ payment_intent: paid.intent, amount: 7_501 })),
    ).toEqual([400, REFUSED, undefined]);
    const next = await stripe.refunds.create({ payment_intent: paid.intent, amount: 1 });
    expect(next.status).toBe('succeeded');
    await refundControl(id, 'succeed');
    const done = await stripe.refunds.retrieve(id);
    expect(done).toMatchObject({ status: 'succeeded', pending_reason: null });
    expect(done.failure_reason).toBeUndefined();
    expect(done.balance_transaction).toBeTruthy();
    expect(since(n)).toEqual([
      ['credit_note.created', note.id],
      ['refund.created', id],
      ['refund.created', next.id],
      ['refund.updated', id],
    ]);
    expect(sent.slice(n).map((e) => e.data.object.status)).toEqual([
      'issued',
      'pending',
      'succeeded',
      'succeeded',
    ]);
    await controlRefused(`/mock/refunds/${id}/succeed`);
  });

  it('a refund fails or is canceled with its reason, pending or not; the money can go again', async () => {
    const paid = await paidInvoice([10_000]);
    await holdNext(paid);
    const held = refundIdOf(await creditAll(paid, [10_000]));
    let n = sent.length;
    const failed = await refundControl(held, 'fail', { reason: 'insufficient_funds' });
    expect(failed).toMatchObject({ status: 'failed', failure_reason: 'insufficient_funds' });
    expect(failed.failure_balance_transaction).toBeTruthy();
    expect(await stripe.refunds.retrieve(held)).toMatchObject(failed);
    expect(since(n)).toEqual([
      ['refund.updated', held],
      ['refund.failed', held],
    ]);

    // Tried again without a credit note, which already took its amount off the invoice.
    const again = await stripe.refunds.create({ payment_intent: paid.intent, amount: 12_500 });
    expect(again.status).toBe('succeeded');
    n = sent.length;
    const canceled = await refundControl(again.id, 'cancel');
    expect(canceled).toMatchObject({ status: 'canceled', failure_reason: 'merchant_request' });
    expect(since(n)).toEqual([['refund.updated', again.id]]);

    const third = await stripe.refunds.create({ payment_intent: paid.intent });
    expect(third.amount).toBe(12_500);
    // One that looked paid can still come back.
    expect((await refundControl(third.id, 'fail')).failure_reason).toBe('unknown');
    await controlRefused(`/mock/refunds/${third.id}/fail`);
    await controlRefused(`/mock/refunds/${third.id}/cancel`);
    await controlRefused(`/mock/refunds/${third.id}/fail`, { reason: 'bad_weather' });
  });

  it('a planned refusal: once, saved under its key, but not a conflict or a rate limit', async () => {
    const paid = await paidInvoice([10_000]);
    const next = `/mock/customers/${paid.customer}/next-refund`;
    const ask = { payment_intent: paid.intent, amount: 100 };
    const make = (name: string) =>
      stripe.refunds.create(ask, {
        idempotencyKey: `${paid.intent}:${name}`,
      });
    await control(next, { refuse: 400, code: 'charge_disputed' });
    // The dashboard is another door.
    await control(`/mock/invoices/${paid.invoice}/refund`, { amount: 50 });
    expect(await refused(make('a'))).toEqual([400, REFUSED, 'charge_disputed']);
    expect(await refused(make('a'))).toEqual([400, REFUSED, 'charge_disputed']);
    expect((await make('b')).amount).toBe(100);
    for (const refuse of [409, 429]) {
      await control(next, { refuse });
      expect((await refused(make(`c${refuse}`)))[0]).toBe(refuse);
      expect((await make(`c${refuse}`)).amount).toBe(100);
    }
    expect(await refundsOf(paid)).toHaveLength(4);
    for (const wrong of [
      { refuse: 399 },
      { pending: 'soon' },
      { pending: 'processing', refuse: 400 },
    ])
      await controlRefused(next, wrong);
  });

  it('a refund from the dashboard: no credit note, no metadata, held like any other', async () => {
    const paid = await paidInvoice([10_000]);
    const path = `/mock/invoices/${paid.invoice}/refund`;
    const n = sent.length;
    const part = await control<Stripe.Refund>(path, { amount: 500 });
    await holdNext(paid, 'processing');
    const rest = await control<Stripe.Refund>(path);
    expect([part.amount, part.metadata, part.status]).toEqual([500, {}, 'succeeded']);
    expect([rest.amount, rest.metadata, rest.status]).toEqual([12_000, {}, 'pending']);
    expect(await refundsOf(paid)).toEqual([rest, part]);
    expect((await stripe.creditNotes.list({ invoice: paid.invoice })).data).toEqual([]);
    expect(typesSince(n)).toEqual(['refund.created', 'refund.created']);
    await controlRefused(path);
  });
});

describe('stand-in disputes', () => {
  const states = (d: Stripe.Dispute) => [
    d.status,
    d.is_charge_refundable,
    d.balance_transactions.map((t) => [t.amount, t.fee, t.net, t.reporting_category]),
  ];

  it('withdraws the money, gives it back when won, and lists it with both transactions', async () => {
    const paid = await paidInvoice([10_000], { currency: 'usd' });
    const n = sent.length;
    const { id } = await dispute(paid);
    const find = async () => (await stripe.disputes.list({ payment_intent: paid.intent })).data;
    const [open] = (await find()) as [Stripe.Dispute];
    expect(open).toMatchObject({
      id,
      object: 'dispute',
      amount: 12_500,
      currency: 'usd',
      payment_intent: paid.intent,
      reason: 'fraudulent',
    });
    const out = [-12_500, 1_500, -14_000, 'dispute'];
    expect(states(open)).toEqual(['needs_response', false, [out]]);
    expect(open.balance_transactions[0]).toMatchObject({
      object: 'balance_transaction',
      type: 'adjustment',
      currency: 'usd',
      exchange_rate: null,
      source: id,
    });
    await decide(id, 'win');
    const [won] = (await find()) as [Stripe.Dispute];
    const back = [12_500, 0, 12_500, 'dispute_reversal'];
    expect(states(won)).toEqual(['won', true, [out, back]]);
    expect(since(n)).toEqual([
      ['charge.dispute.created', id],
      ['charge.dispute.funds_withdrawn', id],
      ['charge.dispute.closed', id],
      ['charge.dispute.funds_reinstated', id],
    ]);
    await controlRefused(`/mock/disputes/${id}/lose`);
  });

  it('a lost dispute keeps the money, until a late win', async () => {
    const paid = await paidInvoice([10_000], { currency: 'usd' });
    const { id } = await dispute(paid, { reason: 'product_not_received' });
    const n = sent.length;
    const lost = await decide(id, 'lose');
    expect([lost.status, lost.balance_transactions.length]).toEqual(['lost', 1]);
    expect(typesSince(n)).toEqual(['charge.dispute.closed']);
    await controlRefused(`/mock/disputes/${id}/lose`);
    const won = await decide(id, 'win');
    expect([won.status, won.balance_transactions.length]).toEqual(['won', 2]);
  });

  it('an inquiry moves no money: it closes, or becomes a full dispute', async () => {
    const paid = await paidInvoice([10_000]);
    let n = sent.length;
    const first = await dispute(paid, { inquiry: true });
    expect(states(first)).toEqual(['warning_needs_response', true, []]);
    // The payment can still be refunded.
    await stripe.refunds.create({ payment_intent: paid.intent, amount: 100 });
    for (const act of ['win', 'lose']) await controlRefused(`/mock/disputes/${first.id}/${act}`);
    expect(states(await decide(first.id, 'close'))).toEqual(['warning_closed', true, []]);
    expect(typesSince(n)).toEqual([
      'charge.dispute.created',
      'refund.created',
      'charge.dispute.closed',
    ]);
    await controlRefused(`/mock/disputes/${first.id}/escalate`);

    n = sent.length;
    const second = await dispute(paid, { inquiry: true, amount: 5_000 });
    const full = await decide(second.id, 'escalate');
    expect([full.status, full.balance_transactions.length]).toEqual(['needs_response', 1]);
    expect(since(n)).toEqual([
      ['charge.dispute.created', second.id],
      ['charge.dispute.funds_withdrawn', second.id],
    ]);
  });

  it('an inquiry takes no money once the payment is refunded in full; a pending refund is not that', async () => {
    const paid = await paidInvoice([10_000]);
    const { id } = await dispute(paid, { inquiry: true });
    await stripe.refunds.create({ payment_intent: paid.intent, amount: 12_499 });
    await holdNext(paid);
    const last = await stripe.refunds.create({ payment_intent: paid.intent });
    await refundControl(last.id, 'succeed');
    const n = sent.length;
    expect(await controlRefused(`/mock/disputes/${id}/escalate`)).toMatch(/refunded in full/);
    expect(sent).toHaveLength(n);
    const [still] = (await stripe.disputes.list({ payment_intent: paid.intent })).data;
    expect(states(still as Stripe.Dispute)).toEqual(['warning_needs_response', true, []]);
    expect((await decide(id, 'close')).status).toBe('warning_closed');

    const waiting = await paidInvoice([10_000]);
    const inquiry = await dispute(waiting, { inquiry: true });
    await holdNext(waiting);
    await stripe.refunds.create({ payment_intent: waiting.intent });
    expect((await decide(inquiry.id, 'escalate')).balance_transactions).toHaveLength(1);
  });

  it('is_charge_refundable says for every dispute of a payment whether a refund is refused', async () => {
    const paid = await paidInvoice([10_000]);
    const refundable = async () =>
      (await stripe.disputes.list({ payment_intent: paid.intent })).data.map(
        (d) => d.is_charge_refundable,
      );
    const first = await dispute(paid, { amount: 1_000 });
    const second = await dispute(paid, { amount: 2_000 });
    expect((await dispute(paid, { inquiry: true, amount: 100 })).is_charge_refundable).toBe(false);
    expect((await decide(first.id, 'win')).is_charge_refundable).toBe(false);
    expect(await refundable()).toEqual([false, false, false]);
    await decide(second.id, 'win');
    expect(await refundable()).toEqual([true, true, true]);
  });

  it('for a part, more than once, never above the payment; the transactions are in dollars', async () => {
    const paid = await paidInvoice([10_000]);
    const first = await dispute(paid, { amount: 5_000 });
    expect([first.amount, first.currency]).toEqual([5_000, 'eur']);
    // Only whether money moved can be read from these, not how much of the payment.
    expect(first.balance_transactions[0]).toMatchObject({
      amount: -5_500,
      currency: 'usd',
      exchange_rate: 1.1,
    });
    await controlRefused(`/mock/invoices/${paid.invoice}/dispute`, { amount: 7_501 });
    const second = await dispute(paid);
    expect(second.amount).toBe(7_500);
    await controlRefused(`/mock/invoices/${paid.invoice}/dispute`);
    const listed = await stripe.disputes.list({ payment_intent: paid.intent });
    expect(listed.data.map((d) => d.id)).toEqual([second.id, first.id]);
    expect((await refused(stripe.disputes.list({ payment_intent: 'pi_none' })))[2]).toBe(
      'resource_missing',
    );
    // After a refund the customer may still dispute the whole payment.
    const refunded = await paidInvoice([10_000]);
    await creditAll(refunded, [4_000]);
    expect((await dispute(refunded)).amount).toBe(12_500);
  });

  it('a lost dispute gives a part back, and the rest with a late win', async () => {
    const paid = await paidInvoice([10_000]);
    const { id } = await dispute(paid);
    const give = `/mock/disputes/${id}/return`;
    await controlRefused(give, { amount: 5_000 });
    await decide(id, 'lose');
    for (const wrong of [{}, { amount: 0 }, { amount: 12_500 }, { part: 1 }])
      await controlRefused(give, wrong);
    const n = sent.length;
    const amounts = (d: Stripe.Dispute) => [d.status, d.balance_transactions.map((t) => t.amount)];
    // In dollars at 1.1, 3,333 is 3,666.3.
    expect(amounts(await control<Stripe.Dispute>(give, { amount: 3_333 }))).toEqual([
      'lost',
      [-13_750, 3_666],
    ]);
    expect(since(n)).toEqual([['charge.dispute.funds_reinstated', id]]);
    const gone = async () => {
      const path = `/mock/ledger?customer=${paid.customer}`;
      const { invoices } = await read<{ invoices: { disputedMinor: number }[] }>(path);
      return invoices.map(({ disputedMinor }) => disputedMinor);
    };
    expect(await gone()).toEqual([9_167]);
    // Still charged back; and no more than what is still gone can come back.
    expect(await refused(stripe.refunds.create({ payment_intent: paid.intent }))).toEqual([
      400,
      REFUSED,
      'charge_disputed',
    ]);
    await controlRefused(give, { amount: 9_167 });
    expect(amounts(await decide(id, 'win'))).toEqual(['won', [-13_750, 3_666, 10_084]]);
    expect(await gone()).toEqual([0]);
  });

  it('a disputed payment cannot be refunded until it is won; credit to the balance can', async () => {
    const paid = await paidInvoice([10_000]);
    const { id } = await dispute(paid, { amount: 1_000 });
    const disputed = [400, REFUSED, 'charge_disputed'];
    const refund = { payment_intent: paid.intent, amount: 100 };
    const note = { invoice: paid.invoice, lines: noteLines(paid, [80]) };
    expect(await refused(stripe.refunds.create(refund))).toEqual(disputed);
    expect(await refused(stripe.creditNotes.create({ ...note, refund_amount: 100 }))).toEqual(
      disputed,
    );
    await controlRefused(`/mock/invoices/${paid.invoice}/refund`);
    expect((await stripe.creditNotes.create({ ...note, credit_amount: 100 })).total).toBe(100);
    await decide(id, 'lose');
    expect(await refused(stripe.refunds.create(refund))).toEqual(disputed);
    await decide(id, 'win');
    expect((await stripe.refunds.create(refund)).amount).toBe(100);
  });

  it('a pending refund fails because its payment is disputed, and only then', async () => {
    const paid = await paidInvoice([10_000]);
    await holdNext(paid);
    const id = refundIdOf(await creditAll(paid, [10_000]));
    const reason = 'charge_for_pending_refund_disputed';
    await controlRefused(`/mock/refunds/${id}/fail`, { reason });
    await dispute(paid);
    await controlRefused(`/mock/refunds/${id}/succeed`);
    const n = sent.length;
    expect(await refundControl(id, 'fail', { reason })).toMatchObject({
      status: 'failed',
      failure_reason: reason,
    });
    expect(typesSince(n)).toEqual(['refund.updated', 'refund.failed']);
  });

  it('refuses control calls that are not understood, and invoices not paid by card', async () => {
    const paid = await paidInvoice([10_000]);
    const path = `/mock/invoices/${paid.invoice}/dispute`;
    for (const wrong of [{ amount: 0 }, { inquiry: 'yes' }, { reason: 'rain' }, { sum: 1 }])
      await controlRefused(path, wrong);
    const byBalance = await paidInvoice([1_000], { balance: -5_000 });
    await controlRefused(`/mock/invoices/${byBalance.invoice}/dispute`);
    await controlRefused(`/mock/invoices/${byBalance.invoice}/refund`);
    expect((await stripe.disputes.list({ payment_intent: paid.intent })).data).toEqual([]);
  });
});

describe('stand-in: events held, dropped, repeated, reordered', () => {
  const mode = (name: string) => control('/mock/events', { mode: name });
  const held = () => read<Sent[]>('/mock/events/held');
  const release = (body: unknown = {}) => control('/mock/events/release', body);
  /** How the last `n` events were recorded. */
  const recorded = async (n: number) =>
    (await read<{ type: string; status: number | null; how?: string }[]>('/mock/events'))
      .slice(-n)
      .map((e) => [e.type, e.status, e.how]);

  it('delivers one at a time, before the call that caused them answers, unless told otherwise', async () => {
    const paid = await paidInvoice([10_000]);
    await creditAll(paid, [1_000]);
    expect(typesSince(sent.length - 3)).toEqual([
      'invoice.paid',
      'credit_note.created',
      'refund.created',
    ]);
    expect(await recorded(1)).toEqual([['refund.created', 200, undefined]]);
  });

  it('holds events as they were, and releases them in the order asked for', async () => {
    const paid = await paidInvoice([10_000]);
    const start = 1_900_000_000;
    await control('/mock/clock', { now: start });
    expect(await mode('hold')).toEqual({ mode: 'hold', held: 0 });
    const n = sent.length;
    await holdNext(paid);
    const note = await creditAll(paid, [1_000]);
    await refundControl(refundIdOf(note), 'succeed');
    expect(sent).toHaveLength(n);
    // The truth at Stripe is already another.
    expect((await stripe.refunds.retrieve(refundIdOf(note))).status).toBe('succeeded');
    const [credited, created, updated] = (await held()) as [Sent, Sent, Sent];
    expect((await held()).map((e) => e.type)).toEqual([
      'credit_note.created',
      'refund.created',
      'refund.updated',
    ]);
    await control('/mock/clock', { now: start + DAY });
    expect(await release({ ids: [updated.id, created.id] })).toEqual({
      released: [updated.id, created.id],
      held: 1,
    });
    expect(sent.slice(n)).toEqual([updated, created]);
    expect([created.created, created.data.object.status]).toEqual([start, 'pending']);
    // Signed when it is sent, as Stripe does.
    const signed = Number(/^t=(\d+),/.exec(signatures.at(-1) ?? '')?.[1]);
    expect(Math.abs(signed - Date.now() / 1000)).toBeLessThan(60);
    expect(await recorded(2)).toEqual([
      ['refund.updated', 200, 'held'],
      ['refund.created', 200, 'held'],
    ]);

    // Another mode sends nothing by itself, and what is held can still go.
    expect(await mode('deliver')).toEqual({ mode: 'deliver', held: 1 });
    await release();
    expect(sent.slice(n + 2)).toEqual([credited]);
    expect(await release()).toEqual({ released: [], held: 0 });
  });

  it('releases all of them, first made first, or turned round', async () => {
    const paid = await paidInvoice([10_000]);
    await mode('hold');
    for (const [order, types] of [
      [undefined, ['charge.dispute.created', 'charge.dispute.funds_withdrawn']],
      ['reversed', ['charge.dispute.funds_withdrawn', 'charge.dispute.created']],
    ] as const) {
      const n = sent.length;
      await dispute(paid, { amount: 100 });
      await release(order ? { order } : {});
      expect(typesSince(n)).toEqual(types);
    }
  });

  it('drops events: never delivered, only recorded', async () => {
    const paid = await paidInvoice([10_000]);
    await mode('drop');
    const n = sent.length;
    const { id } = await dispute(paid);
    expect(sent).toHaveLength(n);
    expect(await held()).toEqual([]);
    expect(await recorded(2)).toEqual([
      ['charge.dispute.created', null, 'dropped'],
      ['charge.dispute.funds_withdrawn', null, 'dropped'],
    ]);
    await mode('deliver');
    await decide(id, 'lose');
    expect(typesSince(n)).toEqual(['charge.dispute.closed']);
  });

  it('repeats every event, those of invoices too: the same event twice', async () => {
    await mode('repeat');
    const n = sent.length;
    const paid = await paidInvoice([10_000]);
    await dispute(paid);
    const events = sent.slice(n);
    expect(events.map((e) => e.type)).toEqual([
      'invoice.paid',
      'invoice.paid',
      'charge.dispute.created',
      'charge.dispute.created',
      'charge.dispute.funds_withdrawn',
      'charge.dispute.funds_withdrawn',
    ]);
    expect(events[1]).toEqual(events[0]);
    expect(new Set(events.map((e) => e.id)).size).toBe(3);
    expect(await recorded(2)).toEqual([
      ['charge.dispute.funds_withdrawn', 200, undefined],
      ['charge.dispute.funds_withdrawn', 200, 'repeated'],
    ]);
  });

  it('reorders: each second event goes before the one made before it', async () => {
    const paid = await paidInvoice([10_000]);
    await mode('reorder');
    const n = sent.length;
    const { id } = await dispute(paid);
    expect(typesSince(n)).toEqual(['charge.dispute.funds_withdrawn', 'charge.dispute.created']);
    expect(await recorded(2)).toEqual([
      ['charge.dispute.funds_withdrawn', 200, undefined],
      ['charge.dispute.created', 200, 'reordered'],
    ]);
    // One without a follower waits, and can be released.
    await decide(id, 'lose');
    expect(typesSince(n)).toHaveLength(2);
    expect((await held()).map((e) => e.type)).toEqual(['charge.dispute.closed']);
    await release();
    expect(typesSince(n + 2)).toEqual(['charge.dispute.closed']);
  });

  it('refuses modes, orders and ids that are not understood, and sends nothing then', async () => {
    const paid = await paidInvoice([10_000]);
    for (const wrong of [{}, { mode: 'later' }, { mode: 'hold', when: 1 }])
      await controlRefused('/mock/events', wrong);
    await mode('hold');
    await dispute(paid);
    const [first] = (await held()) as [Sent];
    const n = sent.length;
    for (const wrong of [
      { ids: [first.id, first.id] },
      { ids: [first.id, 'evt_none'] },
      { ids: [first.id], order: 'made' },
      { ids: first.id },
      { order: 'random' },
    ])
      await controlRefused('/mock/events/release', wrong);
    expect(sent).toHaveLength(n);
    expect(await held()).toHaveLength(2);
  });
});

describe('stand-in: own ledger', () => {
  interface Row {
    id: string;
    chargeId: string | null;
    status: string;
    mediaMinor: number;
    feeMinor: number;
    taxMinor: number;
    paidMinor: number;
    creditUsedMinor: number;
    refundedMinor: number;
    disputedMinor: number;
  }
  const ledger = async (customer: string) =>
    (await read<{ invoices: Row[] }>(`/mock/ledger?customer=${customer}`)).invoices;
  const only = async (paid: Paid) => {
    const rows = await ledger(paid.customer);
    expect(rows).toHaveLength(1);
    return rows[0] as Row;
  };
  const moved = (row: Row) => [row.paidMinor, row.refundedMinor, row.disputedMinor];

  it('a paid invoice, its refunds and disputes as they come, go and come back', async () => {
    const paid = await paidInvoice([10_000, 1_500], { chargeId: 'c1' });
    expect(await only(paid)).toEqual({
      id: paid.invoice,
      chargeId: 'c1',
      status: 'paid',
      mediaMinor: 10_000,
      feeMinor: 1_500,
      taxMinor: 2_875,
      paidMinor: 14_375,
      creditUsedMinor: 0,
      refundedMinor: 0,
      disputedMinor: 0,
    });
    await holdNext(paid);
    const refund = refundIdOf(await creditAll(paid, [4_000, 600]));
    // On its way counts; failed does not.
    expect(moved(await only(paid))).toEqual([14_375, 5_750, 0]);
    await dispute(paid, { inquiry: true });
    const { id } = await dispute(paid, { amount: 9_000 });
    expect(moved(await only(paid))).toEqual([14_375, 5_750, 9_000]);
    await refundControl(refund, 'fail', { reason: 'charge_for_pending_refund_disputed' });
    expect(moved(await only(paid))).toEqual([14_375, 0, 9_000]);
    await decide(id, 'lose');
    expect(moved(await only(paid))).toEqual([14_375, 0, 9_000]);
    await decide(id, 'win');
    expect(moved(await only(paid))).toEqual([14_375, 0, 0]);
    await control(`/mock/invoices/${paid.invoice}/refund`, { amount: 100 });
    expect(moved(await only(paid))).toEqual([14_375, 100, 0]);
  });

  it('customer credit: used, given back by a credit note, and an invoice paid without money', async () => {
    const part = await paidInvoice([1_000], { balance: -500 });
    expect(await only(part)).toMatchObject({ paidMinor: 750, creditUsedMinor: 500 });
    await stripe.creditNotes.create({
      invoice: part.invoice,
      lines: noteLines(part, [1_000]),
      refund_amount: 750,
      credit_amount: 500,
    });
    expect(await only(part)).toMatchObject({ creditUsedMinor: 500, refundedMinor: 1_250 });

    // Total 1,000, a credit of 970, too small to charge: 30 were never paid.
    const small = await paidInvoice([800], { balance: -970 });
    expect(await only(small)).toMatchObject({
      status: 'paid',
      paidMinor: 0,
      creditUsedMinor: 970,
    });
    // An older debt of 30 is collected with it: 1,280 paid for a total of 1,250.
    const debt = await paidInvoice([1_000], { balance: 30 });
    expect(await only(debt)).toMatchObject({ paidMinor: 1_280, creditUsedMinor: -30 });
  });

  it('drafts, open and void invoices, oldest first, and only those of the customer', async () => {
    const paid = await paidInvoice([1_000], { balance: -100, chargeId: 'first' });
    await stripe.customers.createBalanceTransaction(paid.customer, {
      amount: -200,
      currency: 'eur',
    });
    const gone = await openInvoice(paid.customer, [2_000], 'eur', 'void');
    await stripe.invoices.voidInvoice(gone.id as string);
    await openInvoice(paid.customer, [3_000], 'eur', 'open');
    await stripe.invoices.create({ customer: paid.customer, currency: 'eur' });
    const row = (r: Row) => [r.chargeId, r.status, r.mediaMinor, r.paidMinor, r.creditUsedMinor];
    expect((await ledger(paid.customer)).map(row)).toEqual([
      ['first', 'paid', 1_000, 1_150, 100],
      ['void', 'void', 2_000, 0, 0],
      ['open', 'open', 3_000, 0, 200],
      [null, 'draft', 0, 0, 0],
    ]);
    const all = (await read<{ invoices: Row[] }>('/mock/ledger')).invoices;
    expect(all.length).toBeGreaterThan(4);
    expect((await fetch(`${mock.url}/mock/ledger?customer=cus_none`)).status).toBe(404);
  });

  it('does not depend on any event being delivered', async () => {
    await control('/mock/events', { mode: 'drop' });
    const paid = await paidInvoice([10_000]);
    await control(`/mock/invoices/${paid.invoice}/refund`, { amount: 2_500 });
    await dispute(paid, { amount: 10_000 });
    expect(moved(await only(paid))).toEqual([12_500, 2_500, 10_000]);
  });
});
