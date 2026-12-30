/**
 * The rows of `tenant.ads_refunds`, one for each refund of ours, and the one way to find what Stripe
 * made of a row (track TADY, Q41.520, contract section 11). A row is written before Stripe is
 * called, so its id, which stands in the metadata at Stripe, is all that is needed to find it.
 */
import type { TenantWriteTx } from '@erp/db';
import type Stripe from 'stripe';
import { type Columns, givenOf, type Reader, readRow, selectOf } from './book.ts';
import type { Parts } from './types.ts';

export type RefundCause = 'stopped' | 'asked' | 'staff' | 'deleted';
/** `sending`: Stripe was not asked yet, or its answer is not known. `waiting`: not at the card yet. */
export type RefundState = 'sending' | 'waiting' | 'done' | 'failed';
/**
 * `refund`: a card refund of a credit note failed and is tried again, for a credit note cannot be; or
 * the credit note over the whole rest of an invoice would be a unit above what the ledger has.
 */
export type RefundVia = 'credit_note' | 'refund';

export interface RefundRow extends Parts {
  id: string;
  chargeId: string;
  /** Upper case. */
  currency: string;
  cause: RefundCause;
  via: RefundVia;
  /** What goes to the card, and what goes to the customer's credit balance. */
  refundMinor: number;
  creditMinor: number;
  state: RefundState;
  stripeCreditNoteId: string | null;
  stripeRefundId: string | null;
  /** Why it failed: Stripe's code, or the reason of the refund. */
  errorCode: string | null;
  syncedAt: Date | null;
  createdAt: Date;
}

const COLUMNS: Columns<RefundRow> = {
  id: ['id', 'uuid'],
  chargeId: ['charge_id', 'uuid'],
  mediaMinor: ['media_minor', 'bigint'],
  feeMinor: ['fee_minor', 'bigint'],
  taxMinor: ['tax_minor', 'bigint'],
  currency: ['currency', 'text'],
  cause: ['cause', 'text'],
  via: ['via', 'text'],
  refundMinor: ['refund_minor', 'bigint'],
  creditMinor: ['credit_minor', 'bigint'],
  state: ['state', 'text'],
  stripeCreditNoteId: ['stripe_credit_note_id', 'text'],
  stripeRefundId: ['stripe_refund_id', 'text'],
  errorCode: ['error_code', 'text'],
  syncedAt: ['synced_at', 'timestamptz'],
  createdAt: ['created_at', 'timestamptz'],
};
/** The longest text `error_code` takes. */
const MAX_CODE = 100;

const REFUNDS = `select ${selectOf(COLUMNS)} from tenant.ads_refunds where tenant_id = $1::uuid`;

/** A refund the caller knows to exist. */
export async function refundOf(db: Reader, id: string): Promise<RefundRow> {
  const [row] = await db.query(`${REFUNDS} and id = $2::uuid`, [db.tenantId, id]);
  if (!row) throw new Error('advertising funds: the refund does not exist');
  return readRow(COLUMNS, row);
}

/** Every refund of a charge in the order written: a credit note before the refund that follows it. */
export async function refundsOf(db: Reader, chargeId: string): Promise<RefundRow[]> {
  const rows = await db.query(`${REFUNDS} and charge_id = $2::uuid order by id`, [
    db.tenantId,
    chargeId,
  ]);
  return rows.map((row) => readRow(COLUMNS, row));
}

/** The refunds that have neither arrived nor failed, oldest first; `withFailed`: those too. */
export async function openRefunds(
  db: Reader,
  { withFailed = false }: { withFailed?: boolean } = {},
): Promise<RefundRow[]> {
  const states: RefundState[] = ['sending', 'waiting', ...(withFailed ? ['failed' as const] : [])];
  const rows = await db.query(`${REFUNDS} and state = any($2::text[]) order by id`, [
    db.tenantId,
    states,
  ]);
  return rows.map((row) => readRow(COLUMNS, row));
}

export async function insertRefund(tx: TenantWriteTx, row: RefundRow): Promise<void> {
  const { columns, holders, values } = givenOf(COLUMNS, row, 2);
  await tx.query(
    `insert into tenant.ads_refunds (tenant_id, ${columns.join(', ')})
     values ($1::uuid, ${holders.join(', ')})`,
    [tx.tenantId, ...values],
  );
}

/** Sets the given members of a refund; one left out or `undefined` stays as it is. */
export async function saveRefund(
  tx: TenantWriteTx,
  id: string,
  { errorCode, ...more }: Partial<RefundRow>,
): Promise<void> {
  const patch = { ...more, errorCode: errorCode?.slice(0, MAX_CODE) };
  const { columns, holders, values } = givenOf(COLUMNS, patch, 3);
  const sets = columns.map((column, i) => `${column} = ${holders[i]}`);
  const saved = await tx.query(
    `update tenant.ads_refunds set ${[...sets, 'updated_at = now()'].join(', ')}
      where tenant_id = $1::uuid and id = $2::uuid returning 1 as saved`,
    [tx.tenantId, id, ...values],
  );
  if (saved.length === 0) throw new Error('advertising funds: the refund does not exist');
}

// ---- What Stripe has of them ----

/** What paid an invoice through Stripe, as `refunds.list` and `refunds.create` take it. */
export type PaymentSource = { payment_intent: string } | { charge: string };

/** Every credit note of an invoice and every refund of its payments, whoever made them. */
export interface RefundFacts {
  notes: Stripe.CreditNote[];
  refunds: Stripe.Refund[];
}

export async function readRefundFacts(
  stripe: Stripe,
  invoiceId: string,
  payments: readonly PaymentSource[],
): Promise<RefundFacts> {
  const notes: Stripe.CreditNote[] = [];
  const refunds: Stripe.Refund[] = [];
  // The refunds first: the note of every refund read here is then among the notes, so that one of
  // ours, which only its note names, is never taken for a refund made outside.
  for (const payment of payments) {
    for await (const refund of stripe.refunds.list({ ...payment, limit: 100 })) {
      refunds.push(refund);
    }
  }
  for await (const note of stripe.creditNotes.list({ invoice: invoiceId, limit: 100 })) {
    notes.push(note);
  }
  return { notes, refunds };
}

/** Whether the money of a refund did not leave us, or came back. */
export const isReturned = ({ status }: Pick<Stripe.Refund, 'status'>): boolean =>
  status === 'failed' || status === 'canceled';

export interface FoundRefund {
  creditNoteId: string | null;
  refundId: string | null;
  state: Exclude<RefundState, 'sending'>;
  /** Why it failed. */
  reason: string | null;
}

const refundIdOf = (note: Stripe.CreditNote): string | null => {
  const refund = note.refunds[0]?.refund;
  return typeof refund === 'string' ? refund : (refund?.id ?? null);
};

/** What Stripe made of a row; null when it has nothing. The only look-up there is. */
export function findRefund(
  { id, via, stripeCreditNoteId, stripeRefundId }: RefundRow,
  { notes, refunds }: RefundFacts,
): FoundRefund | null {
  let creditNoteId: string | null = null;
  let refund: Stripe.Refund | undefined;
  if (via === 'credit_note') {
    const note = notes.find(
      (one) => one.metadata?.refundId === id || one.id === stripeCreditNoteId,
    );
    if (!note) return null;
    creditNoteId = note.id;
    const refundId = refundIdOf(note);
    // All of it went to the balance: that is done at once.
    if (refundId === null) return { creditNoteId, refundId, state: 'done', reason: null };
    refund = refunds.find((one) => one.id === refundId);
    if (!refund) return { creditNoteId, refundId, state: 'waiting', reason: null };
  } else {
    refund = refunds.find((one) => one.metadata?.refundId === id || one.id === stripeRefundId);
    if (!refund) return null;
  }
  const found = { creditNoteId, refundId: refund.id };
  if (isReturned(refund)) {
    return { ...found, state: 'failed', reason: refund.failure_reason ?? refund.status };
  }
  return { ...found, state: refund.status === 'succeeded' ? 'done' : 'waiting', reason: null };
}
