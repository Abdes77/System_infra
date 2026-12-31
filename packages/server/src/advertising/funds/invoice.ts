/**
 * The one Stripe invoice of a charge (track TADY, Q41.508 to Q41.511, contract section 6): draft,
 * two lines, finalise, pay. The process may die after any call; the next call reads what Stripe has
 * and goes on from there, so that a charge has one invoice, two lines and one payment, also when
 * Stripe has forgotten the idempotency keys. Stripe's errors are thrown on unchanged.
 *
 * The row decides first, then Stripe: a void is committed before Stripe hears of it, and the id of
 * an invoice is stored, under the same lock, before the invoice can be paid. So every invoice that
 * could take money is known to the row that was voided. No call to Stripe is inside a transaction.
 */
import type { TenantDb, TenantWriteTx } from '@erp/db';
import type Stripe from 'stripe';
import { stripeClient } from '../../billing/stripe.ts';
import { assertTenantWritable } from '../../hosting/writable.ts';
import { lockFunding } from './book.ts';
import { type ChargeRow, chargeOf, saveCharge } from './charges.ts';
import { cardOf, fundsCustomer } from './customer.ts';
import { changeFunds, type FundsDeps, fundsActor } from './deps.ts';
import { fundsText } from './text.ts';

/** `metadata.kind` of every invoice of this track. */
export const INVOICE_KIND = 'advertising_funds';
/** "Advertising Services", for both until the accountant answers (docs/HUMAN_TODO.md). */
const ADVERTISING_TAX_CODE = 'txcd_20060002';
const FEE_TAX_CODE = 'txcd_20060002';

/** The two lines, in the order they stand on the invoice; `metadata.part` names them. */
const LINES = [
  { part: 'advertising', taxCode: ADVERTISING_TAX_CODE, amountOf: (c: ChargeRow) => c.mediaMinor },
  { part: 'fee', taxCode: FEE_TAX_CODE, amountOf: (c: ChargeRow) => c.feeMinor },
] as const;

/** The two clocks may differ, so the list of a customer's invoices starts this much earlier. */
const CLOCK_SLACK_SECONDS = 3_600;
/** How often `settleVoid` reads an invoice that changes under its calls. */
const SETTLE_READS = 3;

export type PayOutcome = { paid: true } | { paid: false; reason: 'no_card' | 'not_open' };

/** The tenant has no customer of its own, or the invoice is of another one. */
export class NotChargeable extends Error {
  constructor(what: string) {
    super(`advertising funds: ${what}`);
    this.name = 'NotChargeable';
  }
}

// ---- Stripe's answers ----

/** Stripe refused the request as it stands: also what the state of the object does not allow. */
export const isRefusal = (
  stripe: Stripe,
  error: unknown,
): error is Stripe.errors.StripeInvalidRequestError =>
  error instanceof stripe.errors.StripeInvalidRequestError;

/** What the request names does not exist (any more). */
export const isMissing = (stripe: Stripe, error: unknown): boolean =>
  isRefusal(stripe, error) && error.code === 'resource_missing';

/**
 * No answer, no access, a request in conflict or too many of them: Stripe did not begin the work
 * and saved nothing under the key, so the same call may succeed later. Any other error is saved and
 * would be answered again for a day.
 */
export const mayPass = (stripe: Stripe, error: unknown): boolean =>
  !(error instanceof stripe.errors.StripeError) ||
  error.statusCode === undefined ||
  [401, 403, 409, 429].includes(error.statusCode);

/** The invoice as it is now; null when it was deleted. */
export async function invoiceAt(stripe: Stripe, id: string): Promise<Stripe.Invoice | null> {
  try {
    const invoice = await stripe.invoices.retrieve(id);
    return invoice.deleted ? null : invoice;
  } catch (error) {
    if (isMissing(stripe, error)) return null;
    throw error;
  }
}

/** Deletes a draft; one that is gone already is as good. An invoice that is no draft is refused. */
async function deleteDraft(stripe: Stripe, id: string): Promise<void> {
  try {
    await stripe.invoices.del(id);
  } catch (error) {
    if (!isMissing(stripe, error)) throw error;
  }
}

export const customerIdOf = (invoice: Stripe.Invoice): string | null =>
  typeof invoice.customer === 'string' ? invoice.customer : (invoice.customer?.id ?? null);

export const lineOf = (invoice: Stripe.Invoice, part: string) =>
  invoice.lines.data.find((line) => line.metadata.part === part);

/** Whether the invoice asks for exactly what the charge says, from whom it says, without a discount. */
export const isRight = (invoice: Stripe.Invoice, charge: ChargeRow, customer: string): boolean =>
  customerIdOf(invoice) === customer &&
  !invoice.lines.has_more &&
  invoice.lines.data.length === LINES.length &&
  LINES.every(({ part, amountOf }) => lineOf(invoice, part)?.amount === amountOf(charge)) &&
  (invoice.total_discount_amounts ?? []).every(({ amount }) => amount === 0);

// ---- The row ----

type Halt = 'void' | 'again';

/**
 * One change of a charge under the lock, decided by the row as it stands there: what to save, if
 * anything, and what to answer.
 */
function changeCharge<A extends string>(
  db: TenantDb,
  what: string,
  { chargeId, invoiceId }: { chargeId: string; invoiceId: string | null },
  decide: (row: ChargeRow) => { answer: A; patch?: Partial<ChargeRow> },
): Promise<A> {
  return changeFunds(db, fundsActor(), {
    action: `advertising.funds.${what}`,
    apply: async (tx) => {
      await lockFunding(tx);
      const { answer, patch } = decide(await chargeOf(tx, chargeId));
      if (patch) await saveCharge(tx, chargeId, patch);
      return answer;
    },
    audit: (answer) => ({ chargeId, invoiceId, answer }),
  });
}

/** Stores the id, unless the charge is void or another attempt has stored that of its own. */
const storeInvoice = (db: TenantDb, chargeId: string, invoiceId: string) =>
  changeCharge<Halt | 'stored'>(db, 'invoice_stored', { chargeId, invoiceId }, (row) => {
    if (row.state === 'void') return { answer: 'void' };
    if (row.stripeInvoiceId === invoiceId) return { answer: 'stored' };
    if (row.stripeInvoiceId !== null) return { answer: 'again' };
    return { answer: 'stored', patch: { stripeInvoiceId: invoiceId } };
  });

/**
 * Forgets an invoice that is gone at Stripe, so that the next try makes a new one. Never the same
 * try: its key would answer with the deleted invoice.
 */
const forgetInvoice = (db: TenantDb, chargeId: string, invoiceId: string) =>
  changeCharge<Halt>(db, 'invoice_gone', { chargeId, invoiceId }, (row) => {
    if (row.state === 'void') return { answer: 'void' };
    const isHeld = row.stripeInvoiceId === invoiceId && row.state !== 'paid';
    return {
      answer: 'again',
      ...(isHeld && { patch: { stripeInvoiceId: null, paymentUrl: null } }),
    };
  });

/** Stores that the invoice can be paid, and where; a charge that was booked meanwhile stays paid. */
const storeOpened = (db: TenantDb, chargeId: string, invoice: Stripe.Invoice) =>
  changeCharge<Halt | 'opened'>(
    db,
    'invoice_opened',
    { chargeId, invoiceId: invoice.id },
    (row) => {
      if (row.state === 'void') return { answer: 'void' };
      if (row.stripeInvoiceId !== invoice.id) return { answer: 'again' };
      if (row.state === 'paid') return { answer: 'opened' };
      const paymentUrl = invoice.hosted_invoice_url ?? null;
      return { answer: 'opened', patch: { state: 'open', paymentUrl } };
    },
  );

// ---- An attempt ----

/** The id of the charge's invoice when Stripe has one the row does not know of, else of a new draft. */
async function findOrDraft(
  stripe: Stripe,
  db: TenantDb,
  row: ChargeRow,
  { customer, tries, at }: { customer: string; tries: number; at: FundsDeps['at'] },
): Promise<string> {
  const since = Math.floor(row.createdAt.getTime() / 1000) - CLOCK_SLACK_SECONDS;
  for await (const invoice of stripe.invoices.list({
    customer,
    created: { gte: since },
    limit: 100,
  })) {
    // One that somebody voided at Stripe can never be paid.
    if (invoice.metadata?.chargeId === row.id && invoice.status !== 'void') return invoice.id;
  }
  const draft = await stripe.invoices.create(
    {
      customer,
      currency: row.currency.toLowerCase(),
      collection_method: 'charge_automatically',
      auto_advance: false,
      automatic_tax: { enabled: true },
      pending_invoice_items_behavior: 'exclude',
      footer: fundsText('invoice.footer', { percent: String(row.feeBp / 100) }),
      metadata: { kind: INVOICE_KIND, tenantId: db.tenantId, chargeId: row.id },
    },
    { idempotencyKey: `ads:${row.id}:draft:${tries}` },
  );
  await at?.('draft');
  return draft.id;
}

/** Adds the lines the draft lacks. Answers the invoice as it is then; null when it is gone. */
async function withLines(
  stripe: Stripe,
  id: string,
  row: ChargeRow,
  customer: string,
  at: FundsDeps['at'],
): Promise<Stripe.Invoice | null> {
  let invoice = await invoiceAt(stripe, id);
  for (const { part, taxCode, amountOf } of LINES) {
    if (invoice?.status !== 'draft' || lineOf(invoice, part)) continue;
    let isAdded = true;
    try {
      await stripe.invoiceItems.create(
        {
          customer,
          invoice: id,
          amount: amountOf(row),
          currency: row.currency.toLowerCase(),
          description: fundsText(`invoice.${part}`),
          tax_code: taxCode,
          tax_behavior: 'exclusive',
          metadata: { part },
        },
        { idempotencyKey: `ads:${id}:${part}` },
      );
    } catch (error) {
      // An error that lasts: the invoice shows whether the line is there all the same. If it is
      // not, the caller deletes the draft, because the key would answer the error again.
      if (mayPass(stripe, error)) throw error;
      isAdded = false;
    }
    if (isAdded) await at?.(`line_${part}`);
    invoice = await invoiceAt(stripe, id);
  }
  return invoice;
}

/** Finalises a draft with the right lines, deletes another. Null: there is no invoice any more. */
async function finalized(
  stripe: Stripe,
  draft: Stripe.Invoice,
  row: ChargeRow,
  { customer, tries, at }: { customer: string; tries: number; at: FundsDeps['at'] },
): Promise<Stripe.Invoice | null> {
  if (!isRight(draft, row, customer)) {
    await deleteDraft(stripe, draft.id);
    return null;
  }
  let invoice: Stripe.Invoice;
  try {
    invoice = await stripe.invoices.finalizeInvoice(
      draft.id,
      { auto_advance: false },
      { idempotencyKey: `ads:${draft.id}:finalize:${tries}` },
    );
  } catch (error) {
    if (!isRefusal(stripe, error)) throw error;
    // Another attempt finalised it, or a void deleted it: go on with what it is now.
    const now = await invoiceAt(stripe, draft.id);
    if (now?.status === 'draft') throw error;
    return now;
  }
  await at?.('finalized');
  return invoice;
}

/**
 * Makes the invoice of the charge, or goes on with the one it has, until it can be paid. The caller
 * holds the lease; `charge.tries` is its claim and makes the keys, all else is read again.
 *
 * `void`: the row is void. `again`: the draft was removed, or another attempt stored its own; the
 * next try goes on. An invoice that somebody voided at Stripe is answered as it is.
 */
export async function ensureInvoice(
  db: TenantDb,
  charge: ChargeRow,
  deps: FundsDeps = {},
): Promise<Stripe.Invoice | Halt> {
  const stripe = deps.stripe ?? stripeClient();
  const { at } = deps;
  const row = await db.read((tx) => chargeOf(tx, charge.id));
  if (row.state === 'void') return 'void';
  let id = row.stripeInvoiceId;
  let invoice = id === null ? null : await invoiceAt(stripe, id);
  if (id !== null && invoice === null) return forgetInvoice(db, row.id, id);

  if (invoice === null || invoice.status === 'draft') {
    if (row.state === 'paid') throw new Error('advertising funds: a paid charge needs no invoice');
    const customer = await fundsCustomer(db.tenantId, deps);
    if (!customer) throw new NotChargeable('the tenant has no customer to charge');
    const attempt = { customer, tries: charge.tries, at };
    if (id === null) {
      id = await findOrDraft(stripe, db, row, attempt);
      const stored = await storeInvoice(db, row.id, id);
      if (stored !== 'stored') {
        // Another try may have found this same draft and stored it, even opened it: then it is the
        // row's, and the void or that try ends it. Only a draft no row knows is deleted here.
        const { stripeInvoiceId } = await db.read((tx) => chargeOf(tx, row.id));
        if (stripeInvoiceId !== id) await deleteDraft(stripe, id);
        return stored;
      }
      await at?.('stored');
    }
    invoice = await withLines(stripe, id, row, customer, at);
    if (invoice?.status === 'draft') invoice = await finalized(stripe, invoice, row, attempt);
    if (!invoice) return forgetInvoice(db, row.id, id);
  }

  if (invoice.status !== 'open' && invoice.status !== 'paid') {
    const { state } = await db.read((tx) => chargeOf(tx, row.id));
    return state === 'void' ? 'void' : invoice;
  }
  const opened = await storeOpened(db, row.id, invoice);
  if (opened !== 'opened') return opened;
  await at?.('opened');
  return invoice;
}

/**
 * Whether the last answer of the bank was that the customer has to confirm. The row does not know it
 * when the attempt died, or got no answer, before that was stored; Stripe keeps it on the payment.
 */
export async function isConfirmationAsked(
  invoiceId: string,
  deps: FundsDeps = {},
): Promise<boolean> {
  const { data } = await (deps.stripe ?? stripeClient()).invoicePayments.list({
    invoice: invoiceId,
    status: 'open',
    limit: 100,
    expand: ['data.payment.payment_intent'],
  });
  return data.some(({ payment: { payment_intent: intent } }) => {
    if (!intent || typeof intent === 'string') return false;
    const { status, last_payment_error: error } = intent;
    return (
      status === 'requires_action' ||
      error?.code === 'authentication_required' ||
      error?.decline_code === 'authentication_required'
    );
  });
}

/** `not_open` also when Stripe took the payment but does not have the money yet. */
const outcomeOf = (invoice: Stripe.Invoice | null): PayOutcome =>
  invoice?.status === 'paid' ? { paid: true } : { paid: false, reason: 'not_open' };

/**
 * Pays the stored invoice with the saved card of the tenant's own customer. The invoice is read
 * first: one that is paid already, in whatever way, is `paid`. It books nothing. Throws the refusal of a
 * workspace on the move before Stripe is asked to pay; the lease then ends the try.
 */
export async function payInvoice(
  db: TenantDb,
  charge: ChargeRow,
  deps: FundsDeps = {},
): Promise<PayOutcome> {
  const stripe = deps.stripe ?? stripeClient();
  const { stripeInvoiceId: id } = await db.read((tx) => chargeOf(tx, charge.id));
  const invoice = id === null ? null : await invoiceAt(stripe, id);
  if (id === null || invoice?.status !== 'open') return outcomeOf(invoice);

  const customer = await fundsCustomer(db.tenantId, deps);
  if (!customer || customer !== customerIdOf(invoice)) {
    throw new NotChargeable('the invoice is not of the customer to charge');
  }
  const card = await cardOf(customer, db.tenantId, deps);
  if (!card) return { paid: false, reason: 'no_card' };
  // No money is taken that could not be booked: while the workspace moves it is asked for after the move.
  await assertTenantWritable(db, fundsActor());
  // Last, so that a charge voided while the card was looked up is not paid for nothing.
  const { state } = await db.read((tx) => chargeOf(tx, charge.id));
  if (state === 'void') return { paid: false, reason: 'not_open' };

  let answer: Stripe.Invoice;
  try {
    answer = await stripe.invoices.pay(
      id,
      { payment_method: card, off_session: true },
      { idempotencyKey: `ads:${charge.id}:pay:${charge.tries}` },
    );
  } catch (error) {
    if (!isRefusal(stripe, error)) throw error;
    // It may have been paid or voided since it was read.
    const now = await invoiceAt(stripe, id);
    if (now?.status === 'open') throw error;
    return outcomeOf(now);
  }
  await deps.at?.('paid');
  return outcomeOf(answer);
}

// ---- A void ----

/**
 * Voids a charge that is `draft`, `open` or `failed`; one that is `paid` or `void` stays as it is.
 * With an invoice the void is unsettled (`next_at` is set) until `settleVoid` has told Stripe;
 * without one there is nothing that could be paid. The caller writes the events.
 */
export async function markVoid(tx: TenantWriteTx, chargeId: string, now: Date): Promise<void> {
  await lockFunding(tx);
  const { state, stripeInvoiceId } = await chargeOf(tx, chargeId);
  if (state === 'paid' || state === 'void') return;
  await saveCharge(tx, chargeId, { state: 'void', nextAt: stripeInvoiceId === null ? null : now });
}

/**
 * Deletes the draft or voids the open invoice; `paid` when that is too late. When Stripe refuses,
 * the invoice is read again, and only one that has changed is tried again. Both calls may be
 * repeated: the state is read first, so they need no key of ours.
 */
async function endInvoice(stripe: Stripe, id: string): Promise<'void' | 'paid'> {
  let before: Stripe.Invoice['status'] = null;
  let refusal: unknown;
  for (let reads = 0; reads < SETTLE_READS; reads += 1) {
    const invoice = await invoiceAt(stripe, id);
    if (!invoice || invoice.status === 'void') return 'void';
    if (invoice.status === 'paid') return 'paid';
    if (invoice.status === before) break;
    try {
      if (invoice.status === 'draft') await deleteDraft(stripe, id);
      else await stripe.invoices.voidInvoice(id);
      return 'void';
    } catch (error) {
      if (!isRefusal(stripe, error)) throw error;
      before = invoice.status;
      refusal = error;
    }
  }
  throw refusal;
}

/**
 * Tells Stripe about an unsettled void and then settles it. `paid`: the invoice was paid meanwhile;
 * the void stays unsettled until `syncInvoice` has booked the money. Throws when Stripe does not
 * answer or refuses because a payment is under way: the void stays unsettled and is tried again.
 */
export async function settleVoid(
  db: TenantDb,
  chargeId: string,
  deps: FundsDeps = {},
): Promise<'void' | 'paid'> {
  const row = await db.read((tx) => chargeOf(tx, chargeId));
  if (row.state !== 'void') throw new Error('advertising funds: the charge is not void');
  // Settled: there is nothing to do, also when the invoice was paid and has been booked.
  if (row.nextAt === null) return 'void';
  const { stripeInvoiceId: invoiceId } = row;
  if (invoiceId !== null) {
    if ((await endInvoice(deps.stripe ?? stripeClient(), invoiceId)) === 'paid') return 'paid';
    await deps.at?.('voided');
  }
  return changeCharge(db, 'void_settled', { chargeId, invoiceId }, () => ({
    answer: 'void',
    patch: { nextAt: null },
  }));
}
