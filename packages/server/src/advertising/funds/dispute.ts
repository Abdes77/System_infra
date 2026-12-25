/**
 * Money that leaves without us (track TADY, Q41.521, contract section 12): refunds and credit notes
 * made in Stripe's dashboard, and disputes. They are compared, not counted: what Stripe has taken for
 * each of them now, against what the ledger has booked for it. So an event that is repeated, late or
 * lost changes nothing, a part that found no room is booked by the next sync that has room, and money
 * that comes back is booked back.
 *
 * It is the third stage of `syncInvoice`, in the same change as our own refunds and after them.
 */
import type { OutboxEvent, TenantWriteTx } from '@erp/db';
import type Stripe from 'stripe';
import { shareUp } from './amounts.ts';
import { bookEntry, lockFunding, type Reader, readMinor, saveFunding } from './book.ts';
import type { ChargeRow } from './charges.ts';
import { splitLoss } from './loss.ts';
import {
  isReturned,
  type PaymentSource,
  type RefundFacts,
  type RefundRow,
  readRefundFacts,
  refundsOf,
} from './refund-rows.ts';
import { inDays, windDown } from './stop.ts';
import type { LedgerEntry, Parts } from './types.ts';

/** Everything Stripe has that can have taken money of an invoice back, whoever made it. */
export interface LossFacts extends RefundFacts {
  disputes: Stripe.Dispute[];
}

/** One refund, credit note or dispute from outside, and what Stripe has taken for it now. */
export interface Loss {
  id: string;
  type: 'refund' | 'credit' | 'dispute';
  /** In minor units of the charge's currency. */
  targetMinor: number;
}

/** A row of the ledger that belongs to the charge. */
export type ChargedRow = Parts & { sourceKey: string };

/** The kind of the rows of a loss, and what their keys begin with: `<lost>:<id>:<n>`. */
const TYPES = {
  refund: { kind: 'refunded', lost: 'refund', back: 'refund_failed' },
  // A credit note on a paid invoice cannot be voided, so nothing of it comes back.
  credit: { kind: 'refunded', lost: 'credit', back: null },
  dispute: { kind: 'disputed', lost: 'dispute', back: 'dispute_won' },
} as const;

/** What Stripe said is older than what the ledger says by now: it has to be read again. */
export class StaleFacts extends Error {
  constructor() {
    super('advertising funds: Stripe was read before another sync');
    this.name = 'StaleFacts';
  }
}

// ---- What Stripe has taken ----

/** The disputes last: when a refund failed because of a dispute, that dispute is then among them. */
export async function readLossFacts(
  stripe: Stripe,
  invoiceId: string,
  payments: readonly PaymentSource[],
): Promise<LossFacts> {
  const facts = await readRefundFacts(stripe, invoiceId, payments);
  const disputes: Stripe.Dispute[] = [];
  for (const payment of payments) {
    for await (const dispute of stripe.disputes.list({ ...payment, limit: 100 })) {
      disputes.push(dispute);
    }
  }
  return { ...facts, disputes };
}

const sum = (amounts: readonly number[]): number => amounts.reduce((all, one) => all + one, 0);

/**
 * What a transaction moved, in the currency of the dispute: by the rate that Stripe used for it
 * (https://docs.stripe.com/api/balance_transactions/object, `exchange_rate`: the source amount times
 * the rate is the transaction's amount). Null when it names no rate and is in another currency.
 */
function movedBy(
  { amount, currency, exchange_rate }: Stripe.BalanceTransaction,
  disputed: string,
): number | null {
  if (exchange_rate) return Math.round(amount / exchange_rate);
  return exchange_rate === null && currency === disputed ? amount : null;
}

/**
 * Whether `exchange_rate` can be used: it brings the disputed amount to what was first withdrawn.
 * Stripe says that it is the factor between the smallest units, also for JPY; a rate between whole
 * units would be 100 times off there, and the ledger would call a whole dispute lost or won. The
 * comparison is made in the currency of the account, where the amount was rounded; a thousandth more
 * is for the digits the rate itself is cut to.
 */
function isRateRight({ amount, currency, exchange_rate }: Stripe.BalanceTransaction, of: Disputed) {
  if (!exchange_rate) return currency === of.currency;
  return Math.abs(of.amount * exchange_rate + amount) <= 0.5 - amount / 1_000;
}
type Disputed = Pick<Stripe.Dispute, 'amount' | 'currency'>;

/**
 * What a dispute has withdrawn less what came back; an inquiry has moved nothing. A lost one can
 * return a part (https://docs.stripe.com/disputes/best-practices, "Disputes on partially refunded
 * payments"), so its state says nothing, except that a won one gives all back.
 *
 * The first withdrawal is the amount of the dispute. What moved after it is in the currency of our
 * Stripe account and rounded there, each at its own rate, so the proportion of the two sums can be a
 * unit off; it is used only when a transaction does not say its rate, or when the rate of the first
 * withdrawal does not lead to it (`isRateRight`). What each one is rounded by
 * adds up, so when all came back at one rate the sum there decides: nothing is gone.
 */
function withdrawnBy({ amount, currency, status, balance_transactions }: Stripe.Dispute): number {
  if (status === 'won') return 0;
  const moved = balance_transactions
    .filter(({ type }) => type !== 'stripe_fee')
    .toSorted((a, b) => a.created - b.created || a.amount - b.amount);
  const out = moved.find((one) => one.amount < 0);
  if (!out) return 0;
  const isOneRate = moved.every((one) => one.exchange_rate === out.exchange_rate);
  if (isOneRate && sum(moved.map((one) => one.amount)) >= 0) return 0;
  const isUsable = isRateRight(out, { amount, currency });
  let goneMinor = amount;
  for (const one of moved) {
    const minor = one === out ? 0 : isUsable ? movedBy(one, currency) : null;
    if (minor === null) return proportionOf(amount, -out.amount, -sum(moved.map((m) => m.amount)));
    goneMinor -= minor;
  }
  return Math.min(amount, Math.max(0, goneMinor));
}

const proportionOf = (amount: number, firstMinor: number, goneMinor: number): number =>
  goneMinor <= 0 ? 0 : shareUp(amount, Math.min(firstMinor, goneMinor), firstMinor);

/** The part of a credit note that went to the customer's credit balance; its refund counts by itself. */
function creditedBy(note: Stripe.CreditNote): number {
  if (note.customer_balance_transaction === null) return 0;
  const refunded = sum(note.refunds.map(({ amount_refunded }) => amount_refunded));
  return Math.max(0, note.post_payment_amount - refunded - (note.out_of_band_amount ?? 0));
}

/**
 * What was made outside, oldest first. Ours are the refund and the credit note that name a row of
 * `ads_refunds`, and the refund of such a note, which names none itself. A credit note with
 * `restores` only gave customer credit back that an invoice had used without being paid.
 */
export function lossesOf(
  { notes, refunds, disputes }: LossFacts,
  rows: readonly Pick<RefundRow, 'id' | 'stripeCreditNoteId' | 'stripeRefundId'>[],
): Loss[] {
  const rowIds = new Set(rows.map(({ id }) => id));
  const stripeIds = new Set(
    rows.flatMap(({ stripeCreditNoteId, stripeRefundId }) => [stripeCreditNoteId, stripeRefundId]),
  );
  const isOurs = ({ id, metadata }: Stripe.CreditNote | Stripe.Refund): boolean =>
    stripeIds.has(id) || rowIds.has(metadata?.refundId ?? '');
  const ofOurNotes = new Set(
    notes
      .filter(isOurs)
      .flatMap((note) => note.refunds)
      .map(({ refund }) => (typeof refund === 'string' ? refund : refund?.id)),
  );
  const found = [
    ...refunds
      .filter((refund) => !isOurs(refund) && !ofOurNotes.has(refund.id))
      .map(({ id, created, amount, status }) => ({
        id,
        created,
        type: 'refund' as const,
        targetMinor: isReturned({ status }) ? 0 : amount,
      })),
    ...notes
      .filter((note) => !isOurs(note) && !note.metadata?.restores)
      .map((note) => ({
        id: note.id,
        created: note.created,
        type: 'credit' as const,
        targetMinor: creditedBy(note),
      })),
    ...disputes.map((dispute) => ({
      id: dispute.id,
      created: dispute.created,
      type: 'dispute' as const,
      targetMinor: withdrawnBy(dispute),
    })),
  ];
  return found
    .toSorted((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1))
    .map(({ created: _, ...loss }) => loss);
}

// ---- What the ledger lacks ----

type Booking = Parts & Pick<LedgerEntry, 'sourceKey' | 'kind'>;

const totalOf = ({ mediaMinor, feeMinor, taxMinor }: Parts): number =>
  mediaMinor + feeMinor + taxMinor;

/** `a` and `times` times `b`, part by part. */
const add = (a: Parts, b: Parts, times: 1 | -1 = 1): Parts => ({
  mediaMinor: a.mediaMinor + times * b.mediaMinor,
  feeMinor: a.feeMinor + times * b.feeMinor,
  taxMinor: a.taxMinor + times * b.taxMinor,
});
const NONE: Parts = { mediaMinor: 0, feeMinor: 0, taxMinor: 0 };
const allOf = (parts: readonly Parts[]): Parts => parts.reduce((all, one) => add(all, one), NONE);

/**
 * What has to be booked so that the ledger has taken for each loss what Stripe has, as far as the
 * charge still holds it. `rows` are the received, refunded and disputed rows of the charge. What
 * comes back goes first, for it makes room for the others.
 *
 * A dispute always gets a first row, of 0 when nothing is left to take: that row says that
 * collection has ended and staff were told because of it.
 */
export function planLosses(rows: readonly ChargedRow[], losses: readonly Loss[]): Booking[] {
  const compared = losses.map(({ id, type, targetMinor }) => {
    const { kind, lost, back } = TYPES[type];
    const own = rows.filter(({ sourceKey }) =>
      [lost, back].some((prefix) => sourceKey.startsWith(`${prefix}:${id}:`)),
    );
    const taken = add(NONE, allOf(own), -1);
    const missing = targetMinor - totalOf(taken);
    return { id, type, kind, lost, back, taken, missing, number: own.length + 1 };
  });
  const plan: Booking[] = [];
  let rest = allOf(rows);
  for (const { id, kind, back, taken, missing, number } of compared) {
    if (missing >= 0 || back === null) continue;
    const parts = splitLoss(taken, -missing);
    rest = add(rest, parts);
    plan.push({ sourceKey: `${back}:${id}:${number}`, kind, ...parts });
  }
  for (const { id, type, kind, lost, missing, number } of compared) {
    if (missing <= 0) continue;
    const parts = splitLoss(rest, missing);
    if (totalOf(parts) === 0 && !(type === 'dispute' && number === 1)) continue;
    rest = add(rest, parts, -1);
    plan.push({ sourceKey: `${lost}:${id}:${number}`, kind, ...add(NONE, parts, -1) });
  }
  return plan;
}

const ROWS = `select source_key as "sourceKey", media_minor::text as "media", fee_minor::text as "fee",
    tax_minor::text as "tax"
  from tenant.ads_funds
  where tenant_id = $1::uuid and charge_id = $2::uuid and kind in ('received', 'refunded', 'disputed')`;

async function rowsOf(db: Reader, chargeId: string): Promise<ChargedRow[]> {
  const rows = await db.query(ROWS, [db.tenantId, chargeId]);
  return rows.map(({ sourceKey, media, fee, tax }) => ({
    sourceKey: String(sourceKey),
    mediaMinor: readMinor(media),
    feeMinor: readMinor(fee),
    taxMinor: readMinor(tax),
  }));
}

// ---- Stage 3 ----

export interface LossStage {
  /** How many rows of the ledger were written. */
  booked: number;
  /** The keys of the losses booked, for the audit row. */
  keys: string[];
  /** The disputes booked for the first time; staff are told of them after the commit. */
  disputes: string[];
  events: OutboxEvent[];
}

/**
 * Books what the ledger lacks of the losses of an invoice. Call it under the lock, after our own
 * refunds: what one of them brings back can be what a loss from outside has taken. `isStale`: another
 * sync has finished since Stripe was read, so nothing may be booked by it (`StaleFacts`).
 *
 * The first row of a dispute ends collection as a stop does; later ones do not, for the tenant may
 * have started again. When money comes back to a tenant that has stopped, it is due back in 30 days.
 */
export async function syncLosses(
  tx: TenantWriteTx,
  facts: LossFacts,
  { invoiceId, charge, isStale }: { invoiceId: string; charge: ChargeRow; isStale: boolean },
  now: Date,
): Promise<LossStage> {
  const stage: LossStage = { booked: 0, keys: [], disputes: [], events: [] };
  const losses = lossesOf(facts, await refundsOf(tx, charge.id));
  if (losses.length === 0) return stage;
  const rows = await rowsOf(tx, charge.id);
  // Money that never counted cannot be lost.
  if (!rows.some(({ sourceKey }) => sourceKey === `paid:${invoiceId}`)) return stage;
  const plan = planLosses(rows, losses);
  if (plan.length === 0) return stage;
  if (isStale) throw new StaleFacts();

  let leftChange = 0;
  for (const booking of plan) {
    const written = await bookEntry(tx, {
      ...booking,
      currency: charge.currency,
      accountId: null,
      day: null,
      chargeId: charge.id,
      note: null,
    });
    stage.booked += written.length;
    stage.keys.push(booking.sourceKey);
    leftChange += sum(written.map(({ mediaMinor }) => mediaMinor));
  }
  stage.disputes = losses
    .filter(({ id }) => stage.keys.includes(`dispute:${id}:1`))
    .map(({ id }) => id);
  if (stage.disputes.length > 0) {
    stage.events.push(...(await windDown(tx, now, 30)), {
      topic: 'advertising.funds.lowered',
      payload: { cause: 'dispute' },
    });
  } else if (leftChange < 0 && plan.some(({ kind }) => kind === 'refunded')) {
    stage.events.push({ topic: 'advertising.funds.lowered', payload: { cause: 'refund' } });
  }
  if (leftChange > 0 && !(await lockFunding(tx)).renew) {
    await saveFunding(tx, { refundAfter: inDays(now, 30) });
  }
  return stage;
}
