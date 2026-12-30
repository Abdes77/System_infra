/**
 * Money counts when it is paid (track TADY, Q41.512, contract section 7). `syncInvoice` reads the
 * truth from Stripe and books what the ledger lacks; it alone books `received`. It believes
 * Stripe's answer and our own row, never an event or a caller.
 *
 * Stripe is read first. Then one change under the lock on `ads_funding` books all that was found,
 * decided by the rows as they stand there, so that a repeat, a late call or a second process
 * changes nothing: the payment, then our own refunds, then what was lost outside (`dispute.ts`), so
 * that nobody ever sees a state between two of them. Alarms are raised after the commit, once for one
 * invoice and one cause (`alarmed.ts`). It writes two things at Stripe: before that change, customer
 * credit given back for an invoice that no money came for; after it, the refunds of ours that Stripe
 * does not have yet (`continueRefund`).
 */
import { getTenantDb, type OutboxEvent, type TenantDb, type TenantWriteTx } from '@erp/db';
import type Stripe from 'stripe';
import { tenantOfCustomer } from '../../billing/store.ts';
import { stripeClient } from '../../billing/stripe.ts';
import { type FundsAlarmCode, fundsAlarm } from './alarm.ts';
import { isNewStranger, noteAlarm } from './alarmed.ts';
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
  versionOf,
} from './charges.ts';
import { changeFunds, type FundsDeps, fundsActor, fundsOn, nowOf } from './deps.ts';
import { type LossStage, readLossFacts, StaleFacts, syncLosses } from './dispute.ts';
import {
  customerIdOf,
  INVOICE_KIND,
  invoiceAt,
  isMissing,
  isRefusal,
  isRight,
  markVoid,
} from './invoice.ts';
import { splitLoss } from './loss.ts';
import { continueRefund } from './refund.ts';
import {
  findRefund,
  type PaymentSource,
  type RefundFacts,
  type RefundRow,
  refundsOf,
  saveRefund,
} from './refund-rows.ts';
import { inDays, windDown } from './stop.ts';
import { fundsRecipients, tellFundsIn } from './tell.ts';
import type { LedgerEntry, Parts } from './types.ts';

export interface SyncResult {
  /** Null when the invoice leads to no single tenant. */
  tenantId: string | null;
  chargeId: string | null;
  /** How many rows of the ledger this call wrote. */
  booked: number;
  /** The state of the charge afterwards. */
  state: ChargeState | null;
}

export interface SyncOptions {
  /** A refund of ours that Stripe refused: if Stripe does not have it all the same, it has failed. */
  refused?: string;
  /** Stripe's code of that refusal. */
  refusedCode?: string;
  /** False: a refund Stripe does not have yet stays so, for the caller is making it. */
  sends?: boolean;
}

/** What Stripe says about an invoice, read once and before the transaction. */
export interface InvoiceFacts {
  invoice: Stripe.Invoice;
  customer: string | null;
  /** What was paid through Stripe; money that somebody only noted there is not in it. */
  paidMinor: number;
  /** The payments that make up `paidMinor`. */
  payments: PaymentSource[];
}

/** What a stage found and did; the caller writes the events and raises the alarm. */
interface Stage {
  booked: number;
  events: OutboxEvent[];
  alarm: FundsAlarmCode | null;
}
const NOTHING: Stage = { booked: 0, events: [], alarm: null };

const NO_LOSS: LossStage = { booked: 0, keys: [], disputes: [], events: [] };
/** How often Stripe is read anew because another sync finished meanwhile. */
const ROUNDS = 5;

/** The charge is over and so is this invoice of it: an earlier sync, or the void, has decided. */
const isSettled = ({ state, nextAt, stripeInvoiceId }: ChargeRow, invoiceId: string): boolean =>
  state === 'void' && nextAt === null && stripeInvoiceId === invoiceId;

// ---- Stripe's answers ----

/** Null when the invoice does not exist (any more). */
export async function readInvoiceFacts(
  stripe: Stripe,
  invoiceId: string,
): Promise<InvoiceFacts | null> {
  const invoice = await invoiceAt(stripe, invoiceId);
  if (!invoice) return null;
  let paidMinor = 0;
  const payments: PaymentSource[] = [];
  try {
    for await (const { payment, amount_paid } of stripe.invoicePayments.list({
      invoice: invoiceId,
      status: 'paid',
      limit: 100,
    })) {
      // The third type, `payment_record`, is money that did not go through Stripe.
      if (payment.type !== 'payment_intent' && payment.type !== 'charge') continue;
      paidMinor += amount_paid ?? 0;
      const { payment_intent: intent, charge } = payment;
      if (intent)
        payments.push({ payment_intent: typeof intent === 'string' ? intent : intent.id });
      else if (charge) payments.push({ charge: typeof charge === 'string' ? charge : charge.id });
    }
  } catch (error) {
    // A draft that another try deleted since it was read. Only a draft can be deleted.
    if (invoice.status === 'draft' && isMissing(stripe, error)) return null;
    throw error;
  }
  return { invoice, customer: customerIdOf(invoice), paidMinor, payments };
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
 * Whether the money of a paid void charge is part of what an unpaid first charge or raise asks for.
 * A first charge asks for all that is not there yet. A raise asks only for a difference: of a month
 * that a renewal paid when it reaches that month, and else for days the renewal is not for.
 */
const isPaidInto = (paid: ChargeRow, unpaid: ChargeRow): boolean =>
  paid.purpose !== 'renewal' ||
  unpaid.purpose === 'first' ||
  unpaid.throughMonth >= paid.throughMonth;

/**
 * A void charge that was paid all the same stays void; its money counts, and the unpaid charge that
 * replaced it becomes cheaper by it here, so that the tenant never pays both. An unpaid renewal is
 * only voided: the job makes it anew from what is left, which holds the money now.
 *
 * After a stop and a new start on one of the last days of a month the new first charge pays for the
 * next month too, so a renewal of the order before that turns out to be paid makes it cheaper. It
 * stays a first charge, for a void renewal covers no month.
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
    const isRenewal = unpaid.purpose === 'renewal';
    if (!isRenewal && !isPaidInto(paid, unpaid)) continue;
    await markVoid(tx, unpaid.id, now);
    if (isRenewal) continue;
    const cheaper = await insertCharge(
      tx,
      {
        purpose: purpose === 'renewal' ? unpaid.purpose : 'raise',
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

// ---- Stage 2: our own refunds ----

interface RefundStage {
  booked: number;
  /** The refunds that failed now. */
  failed: string[];
  /** The refunds Stripe has to be asked for, in the order to ask. */
  sending: string[];
}

/** Books back what did not reach the customer; the key keeps it to once for each refund. */
async function bookBack(tx: TenantWriteTx, row: RefundRow, parts: Parts): Promise<number> {
  const rows = await bookEntry(tx, {
    ...parts,
    sourceKey: `refund_failed:${row.id}`,
    kind: 'refunded',
    currency: row.currency,
    accountId: null,
    day: null,
    chargeId: row.chargeId,
    note: null,
  });
  return rows.length;
}

/**
 * Brings each refund of ours to what Stripe made of it. A failed one is over: nothing takes it up
 * again. When the card refund of a credit note fails, the part that went to the balance did reach
 * the customer, so only the other one comes back. A refund that Stripe refused and does not have
 * comes back whole; that is decided here, so that a loss from outside that was the reason can be
 * booked in the same change.
 *
 * Only what carries the id of a row is looked at: a credit note that gave customer credit back
 * (`metadata.restores`) is no refund, and whatever was made outside is for the next stage.
 */
async function syncRefunds(
  tx: TenantWriteTx,
  facts: RefundFacts | null,
  chargeId: string,
  { refused, refusedCode }: SyncOptions,
  now: Date,
): Promise<RefundStage> {
  const stage: RefundStage = { booked: 0, failed: [], sending: [] };
  for (const row of await refundsOf(tx, chargeId)) {
    if (row.state === 'failed') continue;
    const found = facts && findRefund(row, facts);
    if (found) {
      if (found.state === 'failed') {
        stage.booked += await bookBack(tx, row, splitLoss(row, row.refundMinor));
        stage.failed.push(row.id);
      }
      await saveRefund(tx, row.id, {
        // An answer read before one that is booked already never takes it back.
        state: row.state === 'done' && found.state === 'waiting' ? 'done' : found.state,
        stripeCreditNoteId: found.creditNoteId,
        stripeRefundId: found.refundId,
        errorCode: found.reason,
        syncedAt: now,
      });
    } else if (row.state === 'sending' && row.id === refused) {
      const { mediaMinor, feeMinor, taxMinor } = row;
      stage.booked += await bookBack(tx, row, { mediaMinor, feeMinor, taxMinor });
      stage.failed.push(row.id);
      await saveRefund(tx, row.id, {
        state: 'failed',
        errorCode: refusedCode ?? 'refused',
        syncedAt: now,
      });
    } else if (row.state === 'sending') stage.sending.push(row.id);
  }
  return stage;
}

// ---- The sync ----

/**
 * Brings the ledger up to what Stripe says of the invoice. Safe to call at any time and any number
 * of times, for a closed tenant and without the feature key too. An invoice that is right but not
 * paid yet books nothing; one that does not match, or was paid without money, raises an alarm too.
 * Last it goes on with the refunds that Stripe does not have yet; when Stripe is silent there, this
 * throws, and all that was found before is booked.
 *
 * Stripe is read outside the lock, so two syncs can finish in another order than they read. What was
 * lost outside, and what a refund of ours brings back, is booked only by an answer that no other sync
 * has overtaken; else it is read again.
 */
export async function syncInvoice(
  invoiceId: string,
  deps: FundsDeps = {},
  opts: SyncOptions = {},
): Promise<SyncResult> {
  for (let round = 0; round < ROUNDS; round += 1) {
    try {
      return await syncOnce(invoiceId, deps, opts);
    } catch (error) {
      if (!(error instanceof StaleFacts)) throw error;
    }
  }
  throw new Error('advertising funds: another sync finished each time an invoice was read');
}

async function syncOnce(
  invoiceId: string,
  deps: FundsDeps,
  opts: SyncOptions,
): Promise<SyncResult> {
  const stripe = deps.stripe ?? stripeClient();
  const facts = await readInvoiceFacts(stripe, invoiceId);
  if (!facts) return { tenantId: null, chargeId: null, booked: 0, state: null };
  const { customer, invoice } = facts;
  const tenantId = customer === null ? null : await tenantOfCustomer(customer, deps.db);
  const db = tenantId === null ? null : getTenantDb(tenantId);
  const namedId = invoice.metadata?.chargeId;
  const found = db && (await db.read((tx) => chargeOfInvoice(tx, invoiceId, namedId)));
  if (!db || !found) {
    if (await isNewStranger(db, invoiceId, invoice.metadata?.tenantId)) {
      await fundsAlarm({ code: 'invoice_mismatch', tenantId, invoiceId });
    }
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
  // Before Stripe is asked what went back: whoever changes the charge from here on may know more.
  const { version, hasRefunds } = await db.read(async (tx) => ({
    version: await versionOf(tx, chargeId),
    hasRefunds: (await refundsOf(tx, chargeId)).length > 0,
  }));
  // Nothing can go back of an invoice that is not paid.
  const lossFacts =
    hasRefunds || invoice.status === 'paid'
      ? await readLossFacts(stripe, invoiceId, facts.payments)
      : null;
  // Only the payment of a renewal is told: at every other one the person is in front of the page.
  const mayRenew = found.purpose === 'renewal' && isUnpaid(found) && invoice.status === 'paid';
  const userIds =
    mayRenew && (await fundsOn(db.tenantId, deps)) ? await fundsRecipients(db.tenantId, deps) : [];
  const now = nowOf(deps);
  const { stage, isNew, refunds, losses, state } = await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.synced',
    apply: async (tx) => {
      const funding = await lockFunding(tx);
      const isStale = (await versionOf(tx, chargeId)) !== version;
      const stage = await syncReceived(tx, facts, await chargeOf(tx, chargeId), funding, now);
      const isNew = await noteAlarm(tx, invoiceId, stage.alarm);
      const refunds = await syncRefunds(tx, lossFacts, chargeId, opts, now);
      // A loss that another sync found no room for wants that money, and this answer may not show it.
      if (isStale && refunds.booked > 0) throw new StaleFacts();
      const losses = lossFacts
        ? await syncLosses(tx, lossFacts, { invoiceId, charge: found, isStale }, now)
        : NO_LOSS;
      const { stripeInvoiceId: heldId, syncedAt } = await chargeOf(tx, chargeId);
      // Written in every case, so that others see that this sync was here (`versionOf`). Another
      // invoice of the charge was read just now, not the one it holds.
      const isRead = heldId === null || heldId === invoiceId;
      await saveCharge(tx, chargeId, { syncedAt: isRead ? now : syncedAt });
      const after = await chargeOf(tx, chargeId);
      if (mayRenew && after.state === 'paid') await tellFundsIn(tx, 'renewed', after, userIds);
      return { stage, isNew, refunds, losses, state: after.state };
    },
    audit: ({ stage: { booked, alarm }, refunds, losses, state }) => ({
      chargeId,
      invoiceId,
      booked: booked + refunds.booked + losses.booked,
      alarm,
      state,
      ...(refunds.failed.length > 0 && { failedRefunds: refunds.failed }),
      ...(losses.keys.length > 0 && { losses: losses.keys }),
    }),
    events: ({ stage, losses }) => [...stage.events, ...losses.events],
  });
  if (stage.alarm && isNew) await fundsAlarm({ code: stage.alarm, tenantId, chargeId, invoiceId });
  for (const refundId of refunds.failed) {
    await fundsAlarm({ code: 'refund_failed', tenantId, chargeId, invoiceId, refundId });
  }
  for (const disputeId of losses.disputes) {
    await fundsAlarm({ code: 'dispute', tenantId, chargeId, invoiceId, disputeId });
  }
  if (opts.sends !== false) {
    for (const id of refunds.sending) await continueRefund(db, id, deps);
  }
  return { tenantId, chargeId, booked: stage.booked + refunds.booked + losses.booked, state };
}

/**
 * Reads the invoice a charge holds once more, for the job and a deletion, which take the one read
 * longest ago first. One that leads to no charge (gone at Stripe) stamps nothing by itself, and one
 * without an answer neither. Both are stamped here, so that they never stand before the others;
 * `failedAt`: with which moment, when Stripe did not answer.
 */
export async function syncHeld(
  db: TenantDb,
  { id, invoiceId }: { id: string; invoiceId: string },
  deps: FundsDeps,
  failedAt?: (now: Date) => Date,
): Promise<void> {
  const putOff = (syncedAt: Date) =>
    changeFunds(db, fundsActor(), {
      action: 'advertising.funds.sync_put_off',
      apply: async (tx) => {
        await lockFunding(tx);
        await saveCharge(tx, id, { syncedAt });
      },
      audit: () => ({ chargeId: id, invoiceId }),
    });
  let chargeId: string | null;
  try {
    ({ chargeId } = await syncInvoice(invoiceId, deps));
  } catch (error) {
    if (failedAt) await putOff(failedAt(nowOf(deps)));
    throw error;
  }
  if (chargeId === null) await putOff(nowOf(deps));
}
