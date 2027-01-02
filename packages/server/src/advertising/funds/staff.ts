/**
 * What staff see and do with the advertising money of one tenant (track TADY, Q41.524, contract
 * sections 13, 17.6 and 17.7). Amounts, ids, states and codes only: no name, no address and no link
 * to a payment page leaves this file. All of it also works for a closed tenant and without the
 * feature key; only a renewal is made for nobody without it.
 */
import { type Actor, ForbiddenError, type TenantDb, type TenantWriteTx } from '@erp/db';
import { type StandingAlarm, standingAlarms } from './alarmed.ts';
import { dayOf, inForce, monthOf } from './amounts.ts';
import { bookEntry, ledgerOf, lockFunding, readFunding, readMinor } from './book.ts';
import { type ChargeRow, unpaidCharges } from './charges.ts';
import { FUNDS_CURRENCIES } from './currencies.ts';
import { changeFunds, type FundsDeps, FundsError, fundsOn, nowOf, sliceOf } from './deps.ts';
import { feeOfTenant } from './fee.ts';
import { markVoid } from './invoice.ts';
import { MARKERS } from './ledger.ts';
import {
  beginRefunds,
  followRefunds,
  REFUND_LANES,
  refundableMinor,
  refundsUnderWay,
} from './refund.ts';
import { openRefunds, type RefundRow } from './refund-rows.ts';
import { type Renewal, renewIn } from './renewal.ts';
import { settleVoids } from './set-budget.ts';
import { isSpendOpen } from './spend.ts';
import { fundsRecipients, tellFundsIn } from './tell.ts';
import { type LedgerEntry, LedgerError, type LedgerKind, type LedgerView } from './types.ts';

/** A call that pays back begins nothing new after this time; what it has begun ends within seconds. */
const REFUND_MS = 14_000;

const isoOf = (at: Date | null | undefined): string | null => at?.toISOString() ?? null;

/** Only staff correct or pay back; a tenant has its own calls. */
function refuseOthers({ staffId }: Actor): void {
  if (!staffId) throw new ForbiddenError('only staff correct or pay back advertising money');
}

function refuseIf(isWrong: boolean, path: string): void {
  if (isWrong) throw new FundsError('bad_input', path);
}

// ---- What there is ----

/** A charge that is not paid yet. */
export type UnpaidCharge = Pick<
  ChargeRow,
  | 'id'
  | 'purpose'
  | 'state'
  | 'throughMonth'
  | 'budgetMinor'
  | 'mediaMinor'
  | 'feeMinor'
  | 'feeBp'
  | 'taxMinor'
  | 'currency'
  | 'tries'
  | 'errorCode'
  | 'stripeInvoiceId'
> & { nextAt: string | null; createdAt: string };

/** A refund that has not arrived, or that failed. */
export type UnfinishedRefund = Pick<
  RefundRow,
  | 'id'
  | 'chargeId'
  | 'via'
  | 'cause'
  | 'state'
  | 'mediaMinor'
  | 'feeMinor'
  | 'taxMinor'
  | 'refundMinor'
  | 'creditMinor'
  | 'currency'
  | 'errorCode'
  | 'stripeCreditNoteId'
  | 'stripeRefundId'
> & { createdAt: string };

export interface FundsOverview {
  /** The monthly budget that holds now, and the one that takes over when `nextFrom` begins. */
  budgetMinor: number | null;
  nextBudgetMinor: number | null;
  nextFrom: string | null;
  /** The budget asked for; a higher one than `budgetMinor` is not paid yet. */
  wantedMinor: number | null;
  /** Null while no budget was ever set and nothing was booked. */
  currency: string | null;
  /** Null: no fee is set, so nothing can be charged. */
  feeBp: number | null;
  feeSource: 'tenant' | 'plan' | null;
  agreedAt: string | null;
  renew: boolean;
  stoppedAt: string | null;
  /** From when on the rest goes back by itself. */
  refundAfter: string | null;
  /**
   * The media `staffRefund` could pay back once no spending is open. Of a stopped tenant without a
   * `refundAfter` it waits for staff: no job plans it again.
   */
  refundableMinor: number;
  ledger: LedgerView;
  /** Oldest first. */
  charges: UnpaidCharge[];
  /** Oldest first; a failed one stays in the list when it was tried again. */
  refunds: UnfinishedRefund[];
  /** The alarms of invoices that stand. */
  alarms: StandingAlarm[];
}

// Member by member, so that a new column (the address of the payment page is one) stays inside.
const chargeOut = (row: ChargeRow): UnpaidCharge => ({
  id: row.id,
  purpose: row.purpose,
  state: row.state,
  throughMonth: row.throughMonth,
  budgetMinor: row.budgetMinor,
  mediaMinor: row.mediaMinor,
  feeMinor: row.feeMinor,
  feeBp: row.feeBp,
  taxMinor: row.taxMinor,
  currency: row.currency,
  tries: row.tries,
  nextAt: isoOf(row.nextAt),
  errorCode: row.errorCode,
  stripeInvoiceId: row.stripeInvoiceId,
  createdAt: row.createdAt.toISOString(),
});

const refundOut = (row: RefundRow): UnfinishedRefund => ({
  id: row.id,
  chargeId: row.chargeId,
  via: row.via,
  cause: row.cause,
  state: row.state,
  mediaMinor: row.mediaMinor,
  feeMinor: row.feeMinor,
  taxMinor: row.taxMinor,
  refundMinor: row.refundMinor,
  creditMinor: row.creditMinor,
  currency: row.currency,
  errorCode: row.errorCode,
  stripeCreditNoteId: row.stripeCreditNoteId,
  stripeRefundId: row.stripeRefundId,
  createdAt: row.createdAt.toISOString(),
});

/** The advertising money of the tenant as it stands; it reads only. */
export async function fundsOverview(db: TenantDb, deps: FundsDeps = {}): Promise<FundsOverview> {
  const now = nowOf(deps);
  const fee = await feeOfTenant(db, deps);
  const { funding, ledger, charges, refunds, alarms } = await db.read(async (tx) => ({
    funding: await readFunding(tx),
    ledger: await ledgerOf(tx),
    charges: await unpaidCharges(tx),
    refunds: await openRefunds(tx, { withFailed: true }),
    alarms: await standingAlarms(tx),
  }));
  // A next budget whose month has begun holds already, also before the job wrote it over.
  const next = funding?.nextFrom && funding.nextFrom > monthOf(now) ? funding : null;
  return {
    budgetMinor: funding && inForce(funding, now),
    nextBudgetMinor: next?.nextBudgetMinor ?? null,
    nextFrom: next?.nextFrom ?? null,
    wantedMinor: funding?.wantedMinor ?? null,
    currency: ledger.currency ?? funding?.currency ?? null,
    feeBp: fee?.feeBp ?? null,
    feeSource: fee?.source ?? null,
    agreedAt: isoOf(funding?.agreedAt),
    renew: funding?.renew ?? false,
    stoppedAt: isoOf(funding?.stoppedAt),
    refundAfter: isoOf(funding?.refundAfter),
    refundableMinor: await refundableMinor(db),
    ledger,
    charges: charges.map(chargeOut),
    refunds: refunds.map(refundOut),
    alarms,
  };
}

// ---- The rows of the ledger ----

/** A row of the ledger; its key is not answered. */
export interface LedgerRowOut extends Omit<LedgerEntry, 'sourceKey'> {
  id: string;
  /**
   * The row is a note of ours: it only remembers something and is no correction by staff. Such a
   * row has the kind `adjusted` or `shared` and amounts of 0.
   */
  isMarker: boolean;
  createdAt: string;
}

const MAX_ROWS = 100;
const DEFAULT_ROWS = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The ids of rows rise in the order written: bookings of a tenant run one after the other.
const ROWS = `select id, split_part(source_key, ':', 1) as "origin", kind,
    media_minor::text as "media", fee_minor::text as "fee", tax_minor::text as "tax", currency,
    account_id as "accountId", day::text as "day", charge_id as "chargeId", note,
    created_at as "createdAt"
  from tenant.ads_funds
  where tenant_id = $1::uuid and ($2::uuid is null or id < $2::uuid)
  order by id desc limit $3::int`;

/** The ledger, newest row first; `nextCursor` goes on after the last row, null at the end. */
export async function fundsRows(
  db: TenantDb,
  { cursor, limit = DEFAULT_ROWS }: { cursor?: string; limit?: number } = {},
): Promise<{ rows: LedgerRowOut[]; nextCursor: string | null }> {
  refuseIf(!Number.isInteger(limit) || limit < 1 || limit > MAX_ROWS, 'limit');
  refuseIf(cursor !== undefined && !UUID.test(cursor), 'cursor');
  // One more, which says whether there is another page.
  const found = await db.read((tx) => tx.query(ROWS, [tx.tenantId, cursor ?? null, limit + 1]));
  const rows = found.slice(0, limit).map((row) => ({
    id: row.id as string,
    kind: row.kind as LedgerKind,
    isMarker: MARKERS.includes(row.origin as string),
    mediaMinor: readMinor(row.media),
    feeMinor: readMinor(row.fee),
    taxMinor: readMinor(row.tax),
    currency: row.currency as string,
    accountId: row.accountId as string | null,
    day: row.day as string | null,
    chargeId: row.chargeId as string | null,
    note: row.note as string | null,
    createdAt: (row.createdAt as Date).toISOString(),
  }));
  return { rows, nextCursor: found.length > limit ? (rows.at(-1)?.id ?? null) : null };
}

// ---- A correction ----

const MIN_REASON = 3;
const MAX_REASON = 500;

/** The reason as the ledger keeps it. */
function noteOf(reason: string): string {
  const note = reason.trim();
  const length = [...note].length;
  // The database takes neither a NUL character nor half a surrogate pair.
  const isUnstorable = note.includes('\0') || /\p{Cs}/u.test(note);
  refuseIf(length < MIN_REASON || length > MAX_REASON || isUnstorable, 'reason');
  return note;
}

/** Books the correction; what the ledger refuses becomes a refusal of the call. */
async function bookCorrection(tx: TenantWriteTx, entry: LedgerEntry): Promise<LedgerEntry[]> {
  try {
    return await bookEntry(tx, entry);
  } catch (error) {
    if (!(error instanceof LedgerError)) throw error;
    if (error.code === 'below_zero') throw new FundsError('below_zero');
    // Together with what is there it could not be counted exactly any more.
    if (error.code === 'bad_entry') throw new FundsError('bad_input', 'mediaMinor');
    throw error;
  }
}

/** What a renewal needs that is read before the transaction, as in the job. */
interface RenewalFacts {
  /** Null: no fee is set. */
  feeBp: number | null;
  userIds: string[];
}

async function renewalFacts(db: TenantDb, deps: FundsDeps): Promise<RenewalFacts | null> {
  if (!(await fundsOn(db.tenantId, deps))) return null;
  const fee = await feeOfTenant(db, deps);
  return { feeBp: fee?.feeBp ?? null, userIds: await fundsRecipients(db.tenantId, deps) };
}

/** What a correction did to the renewal; nothing when no unpaid one was there. */
interface Renewed extends Pick<Renewal, 'events' | 'voided'> {
  chargeId: string | null;
}
const NOT_RENEWED: Renewed = { chargeId: null, events: [], voided: [] };

/**
 * Makes the unpaid renewal anew from what is left now (contract section 17.7): it covers its month,
 * so the job would never make another one, and a tenant whose money comes only from staff would
 * stand still. When its month is over, or no fee is set, it only ends here, and the job makes the
 * one that is due.
 */
async function renewAnew(
  tx: TenantWriteTx,
  { feeBp, userIds }: RenewalFacts,
  now: Date,
): Promise<Renewed> {
  const { renew } = await lockFunding(tx);
  const [unpaid] = renew ? await unpaidCharges(tx, 'renewal') : [];
  if (!unpaid) return NOT_RENEWED;
  const { id, throughMonth: month } = unpaid;
  await markVoid(tx, id, now);
  const isDue = feeBp !== null && month >= monthOf(now);
  const renewal = isDue ? await renewIn(tx, { month, feeBp }, now) : null;
  // One of 0 is paid at once, and no invoice will ever say so.
  if (renewal?.charge.state === 'paid') await tellFundsIn(tx, 'renewed', renewal.charge, userIds);
  return {
    chargeId: renewal?.charge.id ?? null,
    events: renewal?.events ?? [],
    voided: [id, ...(renewal?.voided ?? [])],
  };
}

/**
 * Staff put money in (`mediaMinor` above 0) or take some out, never below 0 (`below_zero`). The same
 * request books once. Money put in makes an unpaid renewal anew; it is never paid out at Stripe.
 * Answers what is left. The first row binds the ledger to a currency, and nobody may guess it: for a
 * tenant that has none yet `currency` (upper case) says it. Missing then, not one we charge in, or
 * another than the tenant's: refused (`bad_input`, `currency`).
 */
export async function adjustFunds(
  db: TenantDb,
  actor: Actor,
  {
    mediaMinor,
    reason,
    currency: given,
  }: { mediaMinor: number; reason: string; currency?: string | undefined },
  deps: FundsDeps = {},
): Promise<{ leftMinor: number }> {
  refuseOthers(actor);
  refuseIf(!Number.isSafeInteger(mediaMinor) || mediaMinor === 0, 'mediaMinor');
  const note = noteOf(reason);
  refuseIf(given !== undefined && !FUNDS_CURRENCIES.has(given), 'currency');
  const facts = mediaMinor > 0 ? await renewalFacts(db, deps) : null;
  const now = nowOf(deps);

  const { voided } = await changeFunds(db, actor, {
    action: 'advertising.funds.adjusted',
    apply: async (tx) => {
      const funding = await lockFunding(tx);
      const before = await ledgerOf(tx);
      const currency = before.currency ?? funding.currency ?? given;
      if (!currency || (given !== undefined && given !== currency)) {
        throw new FundsError('bad_input', 'currency');
      }
      const booked = await bookCorrection(tx, {
        sourceKey: `adjust:${actor.requestId}`,
        kind: 'adjusted',
        mediaMinor,
        feeMinor: 0,
        taxMinor: 0,
        currency,
        accountId: null,
        day: dayOf(now),
        chargeId: null,
        note,
      });
      const isBooked = booked.length > 0;
      return {
        ...(isBooked && facts ? await renewAnew(tx, facts, now) : NOT_RENEWED),
        isBooked,
        leftMinor: [before.leftMinor, (await ledgerOf(tx)).leftMinor],
      };
    },
    audit: ({ leftMinor, chargeId, voided }) => ({ changes: { leftMinor }, chargeId, voided }),
    events: ({ isBooked, events }) =>
      isBooked && mediaMinor < 0
        ? [{ topic: 'advertising.funds.lowered', payload: { cause: 'adjusted' } }]
        : events,
  });
  if (voided.length > 0) {
    await deps.at?.('void_marked');
    await settleVoids(db, deps);
  }
  // Read again: the replaced charge may have been paid meanwhile, and its money is there now.
  return { leftMinor: (await db.read(ledgerOf)).leftMinor };
}

// ---- Paying back ----

/**
 * Pays back what is left, also what failed before. Refused (`spend_open`) while spending may still
 * be booked, and while lead finding is under way; what lead finding booked when it was asked stays,
 * for the refusal comes after that commit. Spending is asked first, since lead finding closes its
 * month when it is asked.
 *
 * A request of the staff app ends after 30 seconds. With hundreds of invoices the call ends before
 * that with a part paid back; the next one goes on with the others. `sliceMs`: a caller with less time
 * than `REFUND_MS` says so; what is begun by then ends some seconds later.
 */
export async function staffRefund(
  db: TenantDb,
  actor: Actor,
  deps: FundsDeps = {},
  { sliceMs = REFUND_MS }: { sliceMs?: number } = {},
): Promise<{ refundMinor: number }> {
  refuseOthers(actor);
  const now = nowOf(deps);
  if (await db.read((tx) => isSpendOpen(tx, now))) throw new FundsError('spend_open');
  const slice = { lanes: REFUND_LANES, goesOn: sliceOf(deps, Math.min(sliceMs, REFUND_MS)) };
  const { first, later } = await refundsUnderWay(db);
  // One whose answer was lost goes on first: for a closed tenant a job does it only once a day.
  await followRefunds(db, first, deps, slice);
  const { refundMinor, isShareOpen } = await beginRefunds(db, actor, 'staff', deps, slice);
  if (isShareOpen) throw new FundsError('spend_open');
  await followRefunds(db, later, deps, slice);
  return { refundMinor };
}

// ---- The comparison with the invoices of the platforms ----

/** What a platform invoiced for one of its accounts in one month. */
export interface InvoicedMonth {
  accountId: string;
  /** `YYYY-MM` */
  month: string;
  invoicedMinor: number;
  currency: string;
}

export interface SpendOfMonth {
  spentMinor: number;
  /** The currency of the tenant's whole ledger; null while it is empty. */
  currency: string | null;
}

export interface SpendDifference {
  ledgerMinor: number;
  /** Our ledger less the invoice: above 0 we booked more. */
  diffMinor: number;
  /** The difference in basis points of the invoice, away from 0; null when the invoice is 0. */
  diffBp: number | null;
  ok: boolean;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const CURRENCY = /^[A-Z]{3}$/;
const MAX_ACCOUNT_ID = 200;
/** The most our ledger may be off: 1%. */
const MAX_OFF_BP = 100;
const WHOLE_BP = 10_000;

/** Refuses (`bad_input`) a line that no platform can have invoiced. */
export function checkInvoiced(line: InvoicedMonth): void {
  const { accountId, month, invoicedMinor, currency } = line;
  const isId = accountId.length >= 1 && accountId.length <= MAX_ACCOUNT_ID;
  refuseIf(!isId || accountId.includes('\0') || /\p{Cs}/u.test(accountId), 'accountId');
  refuseIf(!MONTH.test(month), 'month');
  refuseIf(!Number.isSafeInteger(invoicedMinor) || invoicedMinor < 0, 'invoicedMinor');
  refuseIf(!CURRENCY.test(currency), 'currency');
}

/** The spending booked for one account on the days of a month, with its corrections. */
export async function ledgerSpendOf(
  db: TenantDb,
  { accountId, month }: { accountId: string; month: string },
): Promise<SpendOfMonth> {
  const [row] = await db.read((tx) =>
    tx.query(
      `select (-coalesce(sum(media_minor) filter (where kind in ('spent', 'corrected')
            and account_id = $2 and to_char(day, 'YYYY-MM') = $3), 0))::text as "spent",
          min(currency) as "currency"
        from tenant.ads_funds where tenant_id = $1::uuid`,
      [tx.tenantId, accountId, month],
    ),
  );
  return { spentMinor: readMinor(row?.spent), currency: row?.currency as string | null };
}

/** How far the ledger is off. Nothing of a ledger in another currency can be compared. */
export function compareSpend(
  spend: SpendOfMonth,
  { invoicedMinor, currency }: Pick<InvoicedMonth, 'invoicedMinor' | 'currency'>,
): SpendDifference {
  const isOther = spend.currency !== null && spend.currency !== currency;
  const ledgerMinor = isOther ? 0 : spend.spentMinor;
  const diffMinor = ledgerMinor - invoicedMinor;
  if (invoicedMinor === 0) {
    const isSame = diffMinor === 0;
    return { ledgerMinor, diffMinor, diffBp: isSame ? 0 : null, ok: isSame && !isOther };
  }
  // Rounded away from 0, so that 100 is never shown for a difference above the limit.
  const invoiced = BigInt(invoicedMinor);
  const offBp = (BigInt(Math.abs(diffMinor)) * BigInt(WHOLE_BP) + invoiced - 1n) / invoiced;
  const diffBp = Math.sign(diffMinor) * Math.min(Number(offBp), Number.MAX_SAFE_INTEGER);
  return { ledgerMinor, diffMinor, diffBp: diffBp + 0, ok: !isOther && offBp <= MAX_OFF_BP };
}
