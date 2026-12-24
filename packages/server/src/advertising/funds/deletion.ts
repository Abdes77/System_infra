/**
 * The end of a tenant's advertising money before the tenant is deleted (track TADY, Q41.522, contract
 * sections 13 and 17.6): collection has ended, no invoice can be paid any more, and what is left is
 * paid back. Until then the deletion is refused.
 *
 * No job runs for a closed tenant, so every call of the deletion moves all of it on itself. Nothing
 * waits for ever: spending is open for 35 days after the stop at the most, lead finding too, and a
 * refund that failed is for staff, who pay it back again or book it out.
 *
 * A request ends after 30 seconds, and reading or paying back hundreds of invoices takes longer. So a
 * call begins nothing new after `SLICE_MS` and refuses; what it did stays done, and the next one goes
 * on where it stopped. No invoice stays unread: each has been read within `READ_DAYS` before the end,
 * and the last call reads again as many as its time allows, the one read longest ago first.
 */
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import Stripe from 'stripe';
import { createStripeClient } from '../../billing/stripe.ts';
import { DAY_MS } from './amounts.ts';
import { type Reader, readFunding } from './book.ts';
import { type HeldInvoice, heldInvoices, unpaidCharges, unsettledVoids } from './charges.ts';
import { type FundsDeps, fundsActor, inLanes, nowOf, sliceOf } from './deps.ts';
import { isFailure } from './failure.ts';
import { beginRefunds, continueRefund, refundableMinor } from './refund.ts';
import { openRefunds, type RefundRow } from './refund-rows.ts';
import { settleOne } from './set-budget.ts';
import { isSpendOpen } from './spend.ts';
import { stopFunds } from './stop.ts';
import { syncHeld } from './sync.ts';

/** A call begins nothing new after this time; what it has begun ends within some seconds. */
const SLICE_MS = 14_000;
/**
 * So many invoices at once. Each has one request under way at a time, so at 150 ms for an answer
 * Stripe gets 27 a second, of the 100 it allows, and fewer than 10 at any one address, of 25
 * (https://docs.stripe.com/rate-limits, read 24 December 2026).
 */
const LANES = 4;
/**
 * An invoice read so short a time ago is not read again before everything else is done. Days and not
 * an hour, since staff may call once a day ("try again later"): what earlier calls read must still
 * count, or a tenant with more invoices than one call can read would never get through.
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

async function hasMoney(db: Reader): Promise<boolean> {
  const [row] = await db.query<{ found: boolean }>(
    `select exists (select 1 from tenant.ads_funds where tenant_id = $1::uuid)
        or exists (select 1 from tenant.ads_charges where tenant_id = $1::uuid) as found`,
    [db.tenantId],
  );
  return row?.found === true;
}

/** Whether collection still runs, or something can still be paid. */
async function isCollecting(db: Reader): Promise<boolean> {
  const funding = await readFunding(db);
  if (!funding || funding.renew || funding.stoppedAt === null) return true;
  return (await unpaidCharges(db)).length > 0;
}

/** What one call may do, and what it has read already. */
interface Call {
  db: TenantDb;
  deps: FundsDeps;
  goesOn(): boolean;
  /** The charges whose invoice this call has read. */
  read: Set<string>;
}

/** Reads these invoices; false when the time is over before the last one. */
const readAll = ({ db, deps, goesOn, read }: Call, items: readonly HeldInvoice[]) =>
  inLanes(
    items,
    LANES,
    async (item) => {
      await syncHeld(db, item, deps);
      read.add(item.id);
    },
    goesOn,
  );

/**
 * Ends what can still be paid and books what Stripe knows; false when the time was over before all
 * of it was done. An invoice read within `READ_DAYS` is not read again here (`lookAgain`): this is
 * how the calls of one deletion get through many invoices. The refunds go one by one: one that was
 * made for another invoice than the one its charge holds is not found by reading that invoice.
 */
async function followStripe(call: Call): Promise<boolean> {
  const { db, deps, goesOn } = call;
  const voids = await db.read(unsettledVoids);
  if (!(await inLanes(voids, 1, (row) => settleOne(db, row, deps), goesOn))) return false;
  const since = nowOf(deps).getTime() - READ_DAYS * DAY_MS;
  const isOld = ({ syncedAt }: HeldInvoice) => syncedAt === null || syncedAt.getTime() <= since;
  if (!(await readAll(call, (await db.read(heldInvoices)).filter(isOld)))) return false;
  // The one asked after longest ago first: many that wait at Stripe each get their turn.
  const askedAt = ({ syncedAt }: RefundRow) => syncedAt?.getTime() ?? 0;
  const open = (await db.read((tx) => openRefunds(tx))).toSorted((a, b) => askedAt(a) - askedAt(b));
  // One that is left stays open, so the deletion is refused for it.
  await inLanes(open, LANES, ({ id }) => continueRefund(db, id, deps), goesOn);
  return true;
}

const isRefundUnderWay = async (db: TenantDb): Promise<boolean> =>
  (await db.read((tx) => openRefunds(tx))).length > 0;

/** Whether money is still to go back, or on its way. */
const isRefundOpen = async (db: TenantDb): Promise<boolean> =>
  (await isRefundUnderWay(db)) || (await refundableMinor(db)) > 0;

/**
 * Reads the invoices this call has not read yet, the one read longest ago first, as long as its time
 * lasts. All of them were read within `READ_DAYS`, so what it has no time for was read by an earlier
 * call or by the job.
 */
async function lookAgain(call: Call): Promise<void> {
  const { db, read } = call;
  await readAll(
    call,
    (await db.read(heldInvoices)).filter(({ id }) => !read.has(id)),
  );
}

/** One step towards the end; answers why it is not reached yet, or null. */
async function settle(db: TenantDb, deps: FundsDeps): Promise<FundsNotSettledReason | null> {
  const goesOn = sliceOf(deps, SLICE_MS);
  // First, since the 7 and the 35 days count from the stop.
  if (await db.read(isCollecting)) {
    await stopFunds(db, fundsActor(), { refundNow: true }, deps);
  }
  const call: Call = { db, deps, goesOn, read: new Set() };
  if (!(await followStripe(call))) return 'advertising_not_settled';
  const now = nowOf(deps);
  // Before lead finding, which closes its month when it is asked.
  if (await db.read((tx) => isSpendOpen(tx, now))) {
    await lookAgain(call);
    return 'advertising_not_settled';
  }
  // Asks lead finding also when nothing goes back.
  const slice = { lanes: LANES, goesOn };
  const { isShareOpen } = await beginRefunds(db, fundsActor(), 'deleted', deps, slice);
  if (isShareOpen) return 'advertising_not_settled';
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
 */
export async function settleFundsForDeletion(
  tenantId: string,
  given: FundsDeps = {},
): Promise<void> {
  // As the database writes it: a refund keeps the id at Stripe.
  const id = tenantId.toLowerCase();
  if (!(await (given.platform ?? platformApi()).tenant_runtime(id))) return;
  const db = getTenantDb(id);
  if (!(await db.read(hasMoney))) return;
  const deps = { ...given, stripe: given.stripe ?? createStripeClient() };
  let reason: FundsNotSettledReason | null;
  try {
    reason = await settle(db, deps);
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
