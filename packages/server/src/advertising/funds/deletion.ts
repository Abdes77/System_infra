/**
 * The end of a tenant's advertising money before the tenant is deleted (track TADY, Q41.522, contract
 * sections 13 and 17.6): collection has ended, no invoice can be paid any more, and what is left is
 * paid back. Until then the deletion is refused.
 *
 * The closing job comes only once a day to a closed tenant and not at all once the removal began, so
 * every call of the deletion moves all of it on itself; the two decide under the same lock. Nothing
 * waits for ever: spending is open for 35 days after the stop at the most, lead finding too, and a
 * refund that failed is for staff, who pay it back again or book it out.
 *
 * The deletion runs in slices, and reading or paying back hundreds of invoices takes longer than one.
 * So a call begins nothing new after `sliceMs` (`SLICE_MS` at the most) and refuses; what it did stays
 * done, and the next one goes on where it stopped. No invoice stays unread: each has been read within `READ_DAYS` before the end,
 * and the last call reads again as many as its time allows, the one read longest ago first.
 *
 * `fundsUnsettled` is the same question without Stripe and without a write, for the transaction that
 * closes the tenant for good: what a webhook booked since the last call holds the deletion there.
 */
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import Stripe from 'stripe';
import { createStripeClient } from '../../billing/stripe.ts';
import { DAY_MS } from './amounts.ts';
import { type Reader, readFunding } from './book.ts';
import { type HeldInvoice, heldInvoices, unpaidCharges, unsettledVoids } from './charges.ts';
import { type FundsDeps, fundsActor, inLanes, nowOf, sliceOf } from './deps.ts';
import { isFailure } from './failure.ts';
import {
  beginRefunds,
  followRefunds,
  REFUND_LANES,
  type RefundSlice,
  refundableMinor,
  refundableOf,
  refundsUnderWay,
} from './refund.ts';
import { openRefunds } from './refund-rows.ts';
import { settleOne } from './set-budget.ts';
import { isSpendOpen } from './spend.ts';
import { stopFunds } from './stop.ts';
import { syncHeld } from './sync.ts';

/** A call begins nothing new after this time; what it has begun ends within some seconds. */
const SLICE_MS = 14_000;
/**
 * An invoice read so short a time ago is not read again before everything else is done. Days and not
 * an hour, since the deletion calls once an hour, and staff may stop it for some days: what earlier
 * calls read must still count, or a tenant with more invoices than one call can read would never get through.
 */
const READ_DAYS = 7;

/**
 * `advertising_not_settled`: spending or lead finding may still book something, or Stripe does not
 * answer. `advertising_refund_open`: a refund is on its way, or failed and its money is still there.
 */
export type FundsNotSettledReason = 'advertising_not_settled' | 'advertising_refund_open';

/** The tenant's advertising money is not settled: it must not be deleted yet. */
export class FundsNotSettledError extends Error {
  /** `cause`: the error of Stripe, when that is why; the message names its class only. */
  constructor(
    readonly reason: FundsNotSettledReason,
    options?: ErrorOptions,
  ) {
    const { cause } = options ?? {};
    const why = cause instanceof Stripe.errors.StripeError ? ` (${cause.type})` : '';
    super(`the advertising money of the tenant is not settled: ${reason}${why}`, options);
    this.name = 'FundsNotSettledError';
  }
}

/** Whether the tenant ever had such money, or a charge. */
export async function hasMoney(db: Reader): Promise<boolean> {
  const [row] = await db.query<{ found: boolean }>(
    `select exists (select 1 from tenant.ads_funds where tenant_id = $1::uuid)
        or exists (select 1 from tenant.ads_charges where tenant_id = $1::uuid) as found`,
    [db.tenantId],
  );
  return row?.found === true;
}

/** Whether collection still runs, or something can still be paid. */
export async function isCollecting(db: Reader): Promise<boolean> {
  const funding = await readFunding(db);
  if (!funding || funding.renew || funding.stoppedAt === null) return true;
  return (await unpaidCharges(db)).length > 0;
}

/** What one call may do, and what it has read already. */
interface Call extends RefundSlice {
  db: TenantDb;
  deps: FundsDeps;
  /** The charges whose invoice this call has read. */
  read: Set<string>;
}

/** Reads these invoices; false when the time is over before the last one. */
const readAll = ({ db, deps, lanes, goesOn, read }: Call, items: readonly HeldInvoice[]) =>
  inLanes(
    items,
    lanes,
    async (item) => {
      await syncHeld(db, item, deps);
      read.add(item.id);
    },
    goesOn,
  );

/**
 * Ends what can still be paid and books what Stripe knows; false when the time was over before all
 * of it was done. An invoice read within `READ_DAYS` is not read again here (`lookAgain`): this is
 * how the calls of one deletion get through many invoices.
 */
async function followStripe(call: Call): Promise<boolean> {
  const { db, deps, goesOn } = call;
  const voids = await db.read(unsettledVoids);
  if (!(await inLanes(voids, 1, (row) => settleOne(db, row, deps), goesOn))) return false;
  const since = nowOf(deps).getTime() - READ_DAYS * DAY_MS;
  const isOld = ({ syncedAt }: HeldInvoice) => syncedAt === null || syncedAt.getTime() <= since;
  if (!(await readAll(call, (await db.read(heldInvoices)).filter(isOld)))) return false;
  return true;
}

const isRefundUnderWay = async (db: TenantDb): Promise<boolean> =>
  (await db.read((tx) => openRefunds(tx))).length > 0;

/** Whether money is still to go back, or on its way. */
const isRefundOpen = async (db: TenantDb): Promise<boolean> =>
  (await isRefundUnderWay(db)) || (await refundableMinor(db)) > 0;

/**
 * Reads the invoices this call has not read yet, as long as its time lasts: first those with a refund
 * of ours, whose money can still come back and would then be the customer's, each time the one read
 * longest ago first. All of them were read within `READ_DAYS`, so what it has no time for was read by
 * an earlier call or by the job.
 */
async function lookAgain(call: Call): Promise<void> {
  const { db, read } = call;
  const left = (await db.read(heldInvoices)).filter(({ id }) => !read.has(id));
  await readAll(
    call,
    left.toSorted((a, b) => Number(b.hasRefund) - Number(a.hasRefund)),
  );
}

/** One step towards the end; answers why it is not reached yet, or null. */
async function settle(
  db: TenantDb,
  deps: FundsDeps,
  sliceMs: number,
): Promise<FundsNotSettledReason | null> {
  const goesOn = sliceOf(deps, sliceMs);
  // First, since the 7 and the 35 days count from the stop.
  if (await db.read(isCollecting)) {
    await stopFunds(db, fundsActor(), { refundNow: true }, deps);
  }
  const call: Call = { db, deps, lanes: REFUND_LANES, goesOn, read: new Set() };
  if (!(await followStripe(call))) return 'advertising_not_settled';
  // The refunds one by one: one that was made for another invoice than the one its charge holds is
  // not found by reading that invoice. One that is left stays open: the deletion is refused for it.
  const { first, later } = await refundsUnderWay(db);
  await followRefunds(db, first, deps, call);
  const now = nowOf(deps);
  // Before lead finding, which closes its month when it is asked.
  if (await db.read((tx) => isSpendOpen(tx, now))) {
    await lookAgain(call);
    return 'advertising_not_settled';
  }
  // Asks lead finding also when nothing goes back.
  const { isShareOpen } = await beginRefunds(db, fundsActor(), 'deleted', deps, call);
  if (isShareOpen) return 'advertising_not_settled';
  await followRefunds(db, later, deps, call);
  if (await isRefundOpen(db)) return 'advertising_refund_open';
  // Whether nothing changed at Stripe since: a refund that had arrived may have come back.
  await lookAgain(call);
  return (await isRefundOpen(db)) ? 'advertising_refund_open' : null;
}

/**
 * Settles the advertising money of a tenant that is to be deleted, or throws `FundsNotSettledError`.
 * Safe to call any number of times; what one call has done stays done, and with many invoices it takes
 * several. A tenant that never had such money passes without a call to Stripe, and so does one that is
 * gone already: a deletion may be run again.
 *
 * `sliceMs`: a caller with less time than `SLICE_MS` says so; what is begun by then ends some seconds
 * later.
 */
export async function settleFundsForDeletion(
  tenantId: string,
  given: FundsDeps = {},
  { sliceMs = SLICE_MS }: { sliceMs?: number } = {},
): Promise<void> {
  // As the database writes it: a refund keeps the id at Stripe.
  const id = tenantId.toLowerCase();
  if (!(await (given.platform ?? platformApi()).tenant_runtime(id))) return;
  const db = getTenantDb(id);
  if (!(await db.read(hasMoney))) return;
  const deps = { ...given, stripe: given.stripe ?? createStripeClient() };
  let reason: FundsNotSettledReason | null;
  try {
    reason = await settle(db, deps, Math.min(sliceMs, SLICE_MS));
  } catch (error) {
    if (!isFailure(error)) throw error;
    const isUnderWay = await isRefundUnderWay(db);
    throw new FundsNotSettledError(
      isUnderWay ? 'advertising_refund_open' : 'advertising_not_settled',
      { cause: error },
    );
  }
  if (reason) throw new FundsNotSettledError(reason);
}

/** Whether the tenant ever had such money: when not, there is nothing to settle. */
export const hasFunds = (tenantId: string): Promise<boolean> =>
  getTenantDb(tenantId.toLowerCase()).read(hasMoney);

/**
 * Why the tenant's advertising money is not settled by what its database says, or null. It asks nobody
 * and writes nothing, so it can be asked in the transaction that ends the tenant's writes: from there
 * on no payment, refund or loss can be booked any more.
 */
export async function fundsUnsettled(tx: Reader, now: Date): Promise<FundsNotSettledReason | null> {
  if (!(await hasMoney(tx))) return null;
  if (await isCollecting(tx)) return 'advertising_not_settled';
  if ((await unsettledVoids(tx)).length > 0) return 'advertising_not_settled';
  if (await isSpendOpen(tx, now)) return 'advertising_not_settled';
  const isOpen = (await openRefunds(tx)).length > 0 || (await refundableOf(tx)) > 0;
  return isOpen ? 'advertising_refund_open' : null;
}
