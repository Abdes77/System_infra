/**
 * The rows of `tenant.ads_charges` (track TADY, contract sections 6 and 8): what is charged for a
 * month or a raise, and what a paid charge changes. No Stripe here (`invoice.ts`). A tenant has at
 * most one unpaid charge; whoever makes one voids the other in the same transaction.
 */
import type { OutboxEvent, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  type Columns,
  type FundingRow,
  givenOf,
  lockFunding,
  type Reader,
  readRow,
  saveFunding,
  selectOf,
} from './book.ts';
import { floorOf } from './currencies.ts';
import { feeOf } from './fee.ts';

export type ChargePurpose = 'first' | 'renewal' | 'raise';
export type ChargeState = 'draft' | 'open' | 'paid' | 'failed' | 'void';
export type ChargeErrorCode =
  | 'card_declined'
  | 'action_needed'
  | 'no_card'
  | 'tax_location'
  | 'stripe';

export interface ChargeRow {
  id: string;
  purpose: ChargePurpose;
  /** `YYYY-MM`, or `YYYY-MM#<n>`; unique per tenant and purpose. */
  period: string;
  /** The last month (`YYYY-MM`) the charge pays for. */
  throughMonth: string;
  /** The monthly budget that holds once the charge is paid. */
  budgetMinor: number;
  mediaMinor: number;
  feeMinor: number;
  feeBp: number;
  /** Stripe works it out; null until it is known. */
  taxMinor: number | null;
  /** Upper case. */
  currency: string;
  stripeInvoiceId: string | null;
  paymentUrl: string | null;
  state: ChargeState;
  tries: number;
  /** The plan of the next try; on a void row: Stripe still has to be told. */
  nextAt: Date | null;
  /** An attempt runs until then at the latest. */
  leaseUntil: Date | null;
  syncedAt: Date | null;
  errorCode: ChargeErrorCode | null;
  createdAt: Date;
  /** When this track learned of its money, by its own clock; never changed. Null: none came. */
  paidAt: Date | null;
}

export interface NewCharge {
  purpose: ChargePurpose;
  /** The month (`YYYY-MM`) the charge is for; `period` is made of it. */
  month: string;
  throughMonth: string;
  budgetMinor: number;
  mediaMinor: number;
  feeBp: number;
  currency: string;
}

const COLUMNS: Columns<ChargeRow> = {
  id: ['id', 'uuid'],
  purpose: ['purpose', 'text'],
  period: ['period', 'text'],
  throughMonth: ['through_month', 'text'],
  budgetMinor: ['budget_minor', 'bigint'],
  mediaMinor: ['media_minor', 'bigint'],
  feeMinor: ['fee_minor', 'bigint'],
  feeBp: ['fee_bp', 'int'],
  taxMinor: ['tax_minor', 'bigint'],
  currency: ['currency', 'text'],
  stripeInvoiceId: ['stripe_invoice_id', 'text'],
  paymentUrl: ['payment_url', 'text'],
  state: ['state', 'text'],
  tries: ['tries', 'smallint'],
  nextAt: ['next_at', 'timestamptz'],
  leaseUntil: ['lease_until', 'timestamptz'],
  syncedAt: ['synced_at', 'timestamptz'],
  errorCode: ['error_code', 'text'],
  createdAt: ['created_at', 'timestamptz'],
  paidAt: ['paid_at', 'timestamptz'],
};
/** Whether the charge can still be paid, tried or voided. */
export const isUnpaid = ({ state }: Pick<ChargeRow, 'state'>): boolean =>
  state !== 'paid' && state !== 'void';

/**
 * SQL: whether the charge `c` was paid for. A void charge counts when its money came in; a void
 * renewal does not, as it changed no budget.
 */
export const PAID_FOR = `(c.state = 'paid' or (c.state = 'void' and c.purpose <> 'renewal' and exists (
      select 1 from tenant.ads_funds f
        where f.tenant_id = c.tenant_id and f.charge_id = c.id and f.kind = 'received')))`;

const CHARGES = `select ${selectOf(COLUMNS)} from tenant.ads_charges where tenant_id = $1::uuid`;

/** The month (`YYYY-MM`, UTC) of a moment. */
export const monthOf = (at: Date): string => at.toISOString().slice(0, 7);

/** The monthly budget in force: the next one as soon as its month has begun; null when none is. */
export function inForce(
  funding: Pick<FundingRow, 'budgetMinor' | 'nextBudgetMinor' | 'nextFrom'>,
  now: Date,
): number | null {
  const { budgetMinor, nextBudgetMinor, nextFrom } = funding;
  return nextFrom !== null && nextFrom <= monthOf(now) ? nextBudgetMinor : budgetMinor;
}

export async function readCharge(db: Reader, id: string): Promise<ChargeRow | null> {
  const [row] = await db.query(`${CHARGES} and id = $2::uuid`, [db.tenantId, id]);
  return row ? readRow(COLUMNS, row) : null;
}

/** A charge the caller knows to exist. */
export async function chargeOf(db: Reader, id: string): Promise<ChargeRow> {
  const charge = await readCharge(db, id);
  if (!charge) throw new Error('advertising funds: the charge does not exist');
  return charge;
}

/** Another text after each change of the row, so that a reader sees whether somebody wrote it since. */
export async function versionOf(db: Reader, id: string): Promise<string> {
  const [row] = await db.query(
    'select xmin::text as version from tenant.ads_charges where tenant_id = $1::uuid and id = $2::uuid',
    [db.tenantId, id],
  );
  return String(row?.version);
}

/**
 * The charge that holds this invoice; when none does, the one the invoice names in its metadata.
 * What our row holds goes before what stands at Stripe, where metadata can be edited.
 */
export async function chargeOfInvoice(
  db: Reader,
  invoiceId: string,
  namedId: string | undefined,
): Promise<ChargeRow | null> {
  const [row] = await db.query(
    `${CHARGES} and (stripe_invoice_id = $2 or id::text = $3)
      order by (stripe_invoice_id is not distinct from $2) desc limit 1`,
    [db.tenantId, invoiceId, namedId ?? null],
  );
  return row ? readRow(COLUMNS, row) : null;
}

/** Every charge of the tenant, whatever its state, in the order made. */
export async function everyCharge(db: Reader): Promise<ChargeRow[]> {
  const rows = await db.query(`${CHARGES} order by created_at, id`, [db.tenantId]);
  return rows.map((row) => readRow(COLUMNS, row));
}

/** A charge with an invoice at Stripe, whatever its state. */
export interface HeldInvoice {
  /** Of the charge. */
  id: string;
  invoiceId: string;
  syncedAt: Date | null;
  /** Whether a refund of ours was planned for it. */
  hasRefund: boolean;
}

/** The invoice of every charge of the tenant, the one read longest ago first. */
export async function heldInvoices(db: Reader): Promise<HeldInvoice[]> {
  const rows = await db.query(
    `select c.id, c.stripe_invoice_id as "invoiceId", c.synced_at as "syncedAt",
        exists (select 1 from tenant.ads_refunds r
          where r.tenant_id = c.tenant_id and r.charge_id = c.id) as "hasRefund"
      from tenant.ads_charges c
      where c.tenant_id = $1::uuid and c.stripe_invoice_id is not null
      order by c.synced_at nulls first, c.created_at, c.id`,
    [db.tenantId],
  );
  return rows as unknown as HeldInvoice[];
}

/** The charges that are `draft`, `open` or `failed`, oldest first. */
export async function unpaidCharges(db: Reader, purpose?: ChargePurpose): Promise<ChargeRow[]> {
  const rows = await db.query(
    `${CHARGES} and state in ('draft', 'open', 'failed') and purpose = coalesce($2::text, purpose)
      order by created_at, id`,
    [db.tenantId, purpose ?? null],
  );
  return rows.map((row) => readRow(COLUMNS, row));
}

/** The void charges Stripe has not been told of yet, oldest first; while there is one, none is tried. */
export async function unsettledVoids(db: Reader): Promise<ChargeRow[]> {
  const rows = await db.query(
    `${CHARGES} and state = 'void' and next_at is not null order by created_at, id`,
    [db.tenantId],
  );
  return rows.map((row) => readRow(COLUMNS, row));
}

/** Sets the given members of a charge; one left out or `undefined` stays as it is. */
export async function saveCharge(
  tx: TenantWriteTx,
  id: string,
  patch: Partial<ChargeRow>,
): Promise<void> {
  const { columns, holders, values } = givenOf(COLUMNS, patch, 3);
  if (columns.length === 0) return;
  const sets = columns.map((column, i) => `${column} = ${holders[i]}`);
  const saved = await tx.query(
    `update tenant.ads_charges set ${sets.join(', ')}, updated_at = now()
      where tenant_id = $1::uuid and id = $2::uuid returning 1 as saved`,
    [tx.tenantId, id, ...values],
  );
  if (saved.length === 0) throw new Error('advertising funds: the charge does not exist');
}

/**
 * The first `first` or `renewal` of a month has the month alone; every further one, and every
 * raise, has a number. Charges are never deleted, so the count under the lock is never used twice.
 */
async function periodOf(tx: TenantWriteTx, { purpose, month }: NewCharge): Promise<string> {
  const [row] = await tx.query(
    `select count(*)::int as made from tenant.ads_charges
      where tenant_id = $1::uuid and purpose = $2 and left(period, 7) = $3`,
    [tx.tenantId, purpose, month],
  );
  const number = Number(row?.made) + 1;
  return number === 1 && purpose !== 'raise' ? month : `${month}#${number}`;
}

/**
 * Makes a charge, due at once. When media and fee together are 0 or under the floor of the
 * currency nothing is charged: the row has amounts of 0 and no invoice, and it takes effect here,
 * since no invoice will ever say that it was paid. The caller writes the events.
 */
export async function insertCharge(
  tx: TenantWriteTx,
  c: NewCharge,
  now: Date,
): Promise<{ charge: ChargeRow; events: OutboxEvent[] }> {
  if (c.mediaMinor < 0) throw new RangeError('a charge is never below 0');
  const feeMinor = feeOf(c.mediaMinor, c.feeBp);
  // The tax comes on top: without it the invoice is never thought larger than it is.
  const owed = c.mediaMinor + feeMinor;
  if (!Number.isSafeInteger(owed)) throw new RangeError('the charge is no safe integer');
  const nothing = owed < floorOf(c.currency);
  await lockFunding(tx);
  const id = newId();
  const { columns, holders, values } = givenOf(
    COLUMNS,
    {
      id,
      purpose: c.purpose,
      period: await periodOf(tx, c),
      throughMonth: c.throughMonth,
      budgetMinor: c.budgetMinor,
      mediaMinor: nothing ? 0 : c.mediaMinor,
      feeMinor: nothing ? 0 : feeMinor,
      feeBp: c.feeBp,
      taxMinor: nothing ? 0 : null,
      currency: c.currency,
      nextAt: now,
      createdAt: now,
    },
    2,
  );
  await tx.query(
    `insert into tenant.ads_charges (tenant_id, ${columns.join(', ')})
     values ($1::uuid, ${holders.join(', ')})`,
    [tx.tenantId, ...values],
  );
  const events = nothing ? await applyPaid(tx, await chargeOf(tx, id), now) : [];
  return { charge: await chargeOf(tx, id), events };
}

/**
 * The one place where a paid charge takes effect: its state, with the tax given in `charge`, the
 * moment `now` as the one its money was there, and the budget in force. A renewal paid before its month raises the budget only when that month
 * begins, else next month's money could be spent in this one; every other charge counts at once.
 * A charge that is `paid` already changes nothing, one that is `void` throws. The caller writes
 * the events.
 */
export async function applyPaid(
  tx: TenantWriteTx,
  charge: ChargeRow,
  now: Date,
): Promise<OutboxEvent[]> {
  const funding = await lockFunding(tx);
  // As it is under the lock: what the caller read may be older.
  const { id, purpose, state, throughMonth, budgetMinor, currency, paidAt } = await chargeOf(
    tx,
    charge.id,
  );
  if (state === 'void') throw new Error('advertising funds: a void charge takes no effect');
  if (state === 'paid') return [];
  await saveCharge(tx, id, {
    state: 'paid',
    taxMinor: charge.taxMinor,
    nextAt: null,
    leaseUntil: null,
    errorCode: null,
    paidAt: paidAt ?? now,
  });
  const present = inForce(funding, now);
  const later =
    purpose === 'renewal' && throughMonth > monthOf(now) && budgetMinor > (present ?? 0);
  await saveFunding(tx, {
    currency,
    // `present`, not what stands there: a next budget whose month has begun would be lost.
    budgetMinor: later ? present : budgetMinor,
    nextBudgetMinor: later ? budgetMinor : null,
    nextFrom: later ? throughMonth : null,
  });
  return [{ topic: 'advertising.funds.received', payload: { chargeId: id, purpose } }];
}
