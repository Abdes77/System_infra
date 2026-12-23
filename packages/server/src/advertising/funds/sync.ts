/**
 * Money counts when it is paid (track TADY, Q41.512, contract section 7). `syncInvoice` reads the
 * truth from Stripe and books what the ledger lacks; it alone books `received`. It believes
 * Stripe's answer and our own row, never an event or a caller.
 *
 * Stripe is read first. Then one change under the lock on `ads_funding` books all that was found,
 * decided by the rows as they stand there, so that a repeat, a late call or a second process
 * changes nothing. Alarms are raised after the commit. The one thing it writes at Stripe, before that
 * change, is customer credit given back for an invoice that no money came for.
 */
import { getTenantDb, type OutboxEvent, type TenantWriteTx } from '@erp/db';
import type Stripe from 'stripe';
import { tenantOfCustomer } from '../../billing/store.ts';
import { stripeClient } from '../../billing/stripe.ts';
import { type FundsAlarmCode, fundsAlarm } from './alarm.ts';
import { bookEntry, type FundingRow, lockFunding, readState, saveFunding } from './book.ts';
import {
  applyPaid,
  type ChargeRow,
  type ChargeState,
  chargeOf,
  chargeOfInvoice,
  inForce,
  insertCharge,
  isUnpaid,
  saveCharge,
  unpaidCharges,
} from './charges.ts';
import { changeFunds, type FundsDeps, fundsActor, fundsOn } from './deps.ts';
import { customerIdOf, INVOICE_KIND, invoiceAt, isRefusal, isRight, markVoid } from './invoice.ts';
import { inDays, windDown } from './stop.ts';
import { fundsRecipients, tellFundsIn } from './tell.ts';
import type { LedgerEntry } from './types.ts';

export interface SyncResult {
  /** Null when the invoice leads to no single tenant. */
  tenantId: string | null;
  chargeId: string | null;
  /** How many rows of the ledger this call wrote. */
  booked: number;
  /** The state of the charge afterwards. */
  state: ChargeState | null;
}

/** What Stripe says about an invoice, read once and before the transaction. */
interface InvoiceFacts {
  invoice: Stripe.Invoice;
  customer: string | null;
  /** What was paid through Stripe; money that somebody only noted there is not in it. */
  paidMinor: number;
}

/** What a stage found and did; the caller writes the events and raises the alarm. */
interface Stage {
  booked: number;
  events: OutboxEvent[];
  alarm: FundsAlarmCode | null;
}
const NOTHING: Stage = { booked: 0, events: [], alarm: null };

/** The charge is over and so is this invoice of it: an earlier sync, or the void, has decided. */
const isSettled = ({ state, nextAt, stripeInvoiceId }: ChargeRow, invoiceId: string): boolean =>
  state === 'void' && nextAt === null && stripeInvoiceId === invoiceId;

// ---- Stripe's answers ----

/** Null when the invoice does not exist (any more). */
async function readInvoiceFacts(stripe: Stripe, invoiceId: string): Promise<InvoiceFacts | null> {
  const invoice = await invoiceAt(stripe, invoiceId);
  if (!invoice) return null;
  let paidMinor = 0;
  for await (const { payment, amount_paid } of stripe.invoicePayments.list({
    invoice: invoiceId,
    status: 'paid',
    limit: 100,
  })) {
    // The third type, `payment_record`, is money that did not go through Stripe.
    if (payment.type === 'payment_intent' || payment.type === 'charge') {
      paidMinor += amount_paid ?? 0;
    }
  }
  return { invoice, customer: customerIdOf(invoice), paidMinor };
}

/**
 * Whether the money paid and the customer credit used cover the total. A balance is below 0 while
 * the customer has credit. A debt from before was collected with this invoice but is not for it;
 * an amount too small to charge ends as a debt, so nothing was paid for it.
 */
function isCovered({ invoice, paidMinor }: InvoiceFacts): boolean {
  const starting = invoice.starting_balance;
  // Without an ending balance no credit is known to be used.
  const ending = invoice.ending_balance ?? starting;
  const creditUsed = Math.max(0, -starting) - Math.max(0, -ending);
  return paidMinor + creditUsed - Math.max(0, starting) >= invoice.total;
}

/** Whether the invoice, paid or not, names this tenant and asks for exactly what the charge says. */
function isMatch({ invoice, customer }: InvoiceFacts, row: ChargeRow, tenantId: string): boolean {
  if (
    invoice.metadata?.kind !== INVOICE_KIND ||
    invoice.metadata.tenantId !== tenantId ||
    invoice.currency.toUpperCase() !== row.currency
  ) {
    return false;
  }
  // An attempt adds the two lines one after the other, and checks them before it finalises.
  if (invoice.status === 'draft' && invoice.lines.data.length < 2) return true;
  return (
    customer !== null &&
    isRight(invoice, row, customer) &&
    invoice.total_excluding_tax === row.mediaMinor + row.feeMinor
  );
}

const receivedOf = ({ invoice }: InvoiceFacts, row: ChargeRow): LedgerEntry => ({
  sourceKey: `paid:${invoice.id}`,
  kind: 'received',
  mediaMinor: row.mediaMinor,
  feeMinor: row.feeMinor,
  taxMinor: invoice.total - (invoice.total_excluding_tax ?? invoice.total),
  currency: row.currency,
  accountId: null,
  day: null,
  chargeId: row.id,
  note: null,
});

// ---- Customer credit given back ----

/**
 * Whether Stripe marked the invoice paid only by the customer's balance: it used the credit there
 * and left the rest, too small to charge, as a debt. One that somebody marked paid by hand differs.
 */
function isPaidByBalance({ invoice, paidMinor }: InvoiceFacts): boolean {
  const { starting_balance: starting, ending_balance: ending, status, total } = invoice;
  return status === 'paid' && paidMinor === 0 && ending !== null && ending - starting === total;
}

/**
 * Puts the balance back to what it was before an invoice that counts as paid without money, by one
 * credit note over the whole invoice, since nothing may be owed for it. The note is looked up
 * first: the key alone holds for a day only. What Stripe refuses is left to staff, whom the alarm
 * of the sync tells; any other error is thrown, and the next sync tries again.
 */
async function giveCreditBack(
  { invoice }: InvoiceFacts,
  { id: chargeId }: ChargeRow,
  tenantId: string,
  { stripe = stripeClient(), at }: FundsDeps,
): Promise<void> {
  for await (const { metadata } of stripe.creditNotes.list({ invoice: invoice.id, limit: 100 })) {
    if (metadata?.restores === chargeId) return;
  }
  try {
    await stripe.creditNotes.create(
      {
        invoice: invoice.id,
        // A fee of 0% has a line without an amount: there is nothing to credit on it.
        lines: invoice.lines.data
          .filter(({ amount }) => amount !== 0)
          .map(({ id, amount }) => ({ type: 'invoice_line_item', invoice_line_item: id, amount })),
        credit_amount: invoice.total,
        metadata: { kind: INVOICE_KIND, tenantId, restores: chargeId },
      },
      { idempotencyKey: `ads:${invoice.id}:restore` },
    );
  } catch (error) {
    if (!isRefusal(stripe, error)) throw error;
    return;
  }
  await at?.('credit_restored');
}

// ---- Stage 1: received ----

/**
 * The money of a void charge raises the budget in force as far as the tenant has agreed, never
 * down. A higher budget that is already due to begin later stays.
 */
async function raiseByVoid(
  tx: TenantWriteTx,
  paid: ChargeRow,
  funding: FundingRow,
  now: Date,
): Promise<void> {
  const target = Math.min(paid.budgetMinor, funding.agreedBudgetMinor ?? 0);
  if (target <= (inForce(funding, now) ?? 0)) return;
  const isNextHigher = (funding.nextBudgetMinor ?? 0) > target;
  await saveFunding(tx, {
    currency: paid.currency,
    budgetMinor: target,
    ...(!isNextHigher && { nextBudgetMinor: null, nextFrom: null }),
  });
}

/**
 * A void charge that was paid all the same stays void; its money counts, and the unpaid charge that
 * replaced it becomes cheaper by it here, so that the tenant never pays both. An unpaid renewal is
 * only voided: the job makes it anew from what is left, which holds the money now.
 */
async function countVoid(
  tx: TenantWriteTx,
  paid: ChargeRow,
  funding: FundingRow,
  now: Date,
): Promise<OutboxEvent[]> {
  const { id, purpose } = paid;
  // `applyPaid` refuses a void charge, so the moment of its money is kept here, after a stop too.
  if (paid.paidAt === null) await saveCharge(tx, id, { paidAt: now });
  const events: OutboxEvent[] = [
    { topic: 'advertising.funds.received', payload: { chargeId: id, purpose } },
  ];
  if (!funding.renew) return events;
  if (purpose !== 'renewal') await raiseByVoid(tx, paid, funding, now);
  for (const unpaid of await unpaidCharges(tx)) {
    // A renewal pays for its own month, so its money makes no first charge or raise cheaper.
    if (unpaid.purpose !== 'renewal' && purpose === 'renewal') continue;
    await markVoid(tx, unpaid.id, now);
    if (unpaid.purpose === 'renewal') continue;
    const cheaper = await insertCharge(
      tx,
      {
        purpose: 'raise',
        month: unpaid.period.slice(0, 7),
        throughMonth: unpaid.throughMonth,
        budgetMinor: unpaid.budgetMinor,
        mediaMinor: Math.max(0, unpaid.mediaMinor - paid.mediaMinor),
        feeBp: unpaid.feeBp,
        currency: unpaid.currency,
      },
      now,
    );
    events.push(...cheaper.events);
  }
  return events;
}

/** What a payment changes besides the ledger. After a stop it is only due back. */
async function takeEffect(
  tx: TenantWriteTx,
  row: ChargeRow,
  funding: FundingRow,
  now: Date,
): Promise<OutboxEvent[]> {
  const events =
    row.state === 'void' ? await countVoid(tx, row, funding, now) : await applyPaid(tx, row, now);
  if (!funding.renew) {
    const { budgetMinor, nextBudgetMinor, nextFrom } = funding;
    const refundAfter = inDays(now, 30);
    await saveFunding(tx, { budgetMinor, nextBudgetMinor, nextFrom, refundAfter });
  }
  return events;
}

/**
 * Stripe counts the invoice as paid, but no money came for it. The charge ends; for a first charge
 * or a renewal collection ends too, because the next renewal would do the same again.
 */
async function endWithoutMoney(
  tx: TenantWriteTx,
  row: ChargeRow,
  now: Date,
): Promise<OutboxEvent[]> {
  if (row.state === 'paid') return [];
  await saveCharge(tx, row.id, { state: 'void', nextAt: null });
  return isUnpaid(row) && row.purpose !== 'raise' ? windDown(tx, now, 30) : [];
}

/** Books the payment of the invoice, or says why it does not count. */
async function syncReceived(
  tx: TenantWriteTx,
  facts: InvoiceFacts,
  row: ChargeRow,
  funding: FundingRow,
  now: Date,
): Promise<Stage> {
  const { invoice } = facts;
  // Only the invoice the row holds may end the row or settle its void: another one says nothing
  // about whether that one can still be paid.
  const isHeld = row.stripeInvoiceId === invoice.id;
  const isUnsettled = row.state === 'void' && row.nextAt !== null;
  if (invoice.status === 'void') {
    if (isHeld && (isUnpaid(row) || isUnsettled)) {
      await saveCharge(tx, row.id, { state: 'void', nextAt: null });
    }
    return NOTHING;
  }

  const entry = receivedOf(facts, row);
  const { known, currency } = await readState(tx, entry);
  if (!known) {
    const isLedgers = currency === null || currency === row.currency;
    if (!isMatch(facts, row, tx.tenantId) || !isLedgers) {
      // An invoice that is still open can be paid: then Stripe has yet to be told of the void.
      if (isHeld && isUnsettled && invoice.status === 'paid') {
        await saveCharge(tx, row.id, { nextAt: null });
      }
      return { ...NOTHING, alarm: 'invoice_mismatch' };
    }
    // Not paid yet, or declined: nobody has to look at that.
    if (invoice.status !== 'paid') return NOTHING;
    if (!isCovered(facts)) {
      const isOther = row.stripeInvoiceId !== null && !isHeld;
      const events = isOther ? [] : await endWithoutMoney(tx, row, now);
      return { ...NOTHING, events, alarm: 'paid_without_money' };
    }
  } else if (!isHeld || !(isUnpaid(row) || isUnsettled)) return NOTHING;

  const booked = await bookEntry(tx, entry);
  await saveCharge(tx, row.id, {
    // Kept, so that the invoice is read again later also when an attempt died before storing it.
    ...(row.stripeInvoiceId === null && { stripeInvoiceId: invoice.id }),
    ...(row.state === 'void' && { taxMinor: entry.taxMinor, ...(isHeld && { nextAt: null }) }),
  });
  const events = await takeEffect(tx, { ...row, taxMinor: entry.taxMinor }, funding, now);
  return { booked: booked.length, events, alarm: null };
}

// ---- The sync ----

/**
 * Brings the ledger up to what Stripe says of the invoice. Safe to call at any time and any number
 * of times, for a closed tenant and without the feature key too. An invoice that is right but not
 * paid yet books nothing; one that does not match, or was paid without money, raises an alarm too.
 */
export async function syncInvoice(invoiceId: string, deps: FundsDeps = {}): Promise<SyncResult> {
  const facts = await readInvoiceFacts(deps.stripe ?? stripeClient(), invoiceId);
  if (!facts) return { tenantId: null, chargeId: null, booked: 0, state: null };
  const { customer, invoice } = facts;
  const tenantId = customer === null ? null : await tenantOfCustomer(customer, deps.db);
  const db = tenantId === null ? null : getTenantDb(tenantId);
  const namedId = invoice.metadata?.chargeId;
  const found = db && (await db.read((tx) => chargeOfInvoice(tx, invoiceId, namedId)));
  if (!db || !found) {
    await fundsAlarm({ code: 'invoice_mismatch', tenantId, invoiceId });
    return { tenantId, chargeId: null, booked: 0, state: null };
  }

  // The row is settled only after the credit note was made or refused. After a refusal staff put the
  // balance right by hand, so a late sync must not give the credit back a second time.
  if (
    !isSettled(found, invoice.id) &&
    isMatch(facts, found, db.tenantId) &&
    !isCovered(facts) &&
    isPaidByBalance(facts)
  ) {
    await giveCreditBack(facts, found, db.tenantId, deps);
  }

  const chargeId = found.id;
  // Only the payment of a renewal is told: at every other one the person is in front of the page.
  const mayRenew = found.purpose === 'renewal' && isUnpaid(found) && invoice.status === 'paid';
  const userIds =
    mayRenew && (await fundsOn(db.tenantId, deps)) ? await fundsRecipients(db.tenantId, deps) : [];
  const now = deps.now?.() ?? new Date();
  const { stage, state } = await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.synced',
    apply: async (tx) => {
      const funding = await lockFunding(tx);
      const stage = await syncReceived(tx, facts, await chargeOf(tx, chargeId), funding, now);
      await saveCharge(tx, chargeId, { syncedAt: now });
      const after = await chargeOf(tx, chargeId);
      if (mayRenew && after.state === 'paid') await tellFundsIn(tx, 'renewed', after, userIds);
      return { stage, state: after.state };
    },
    audit: ({ stage: { booked, alarm }, state }) => ({ chargeId, invoiceId, booked, alarm, state }),
    events: ({ stage }) => stage.events,
  });
  if (stage.alarm) await fundsAlarm({ code: stage.alarm, tenantId, chargeId, invoiceId });
  return { tenantId, chargeId, booked: stage.booked, state };
}
