/**
 * The end of a tenant's advertising money before the tenant is deleted (track TADY, Q41.522, contract
 * sections 13 and 17.6): collection has ended, no invoice can be paid any more, and what is left is
 * paid back. Until then the deletion is refused.
 *
 * No job runs for a closed tenant, so every call of the deletion moves all of it on itself. Nothing
 * waits for ever: spending is open for 35 days after the stop at the most, lead finding too, and a
 * refund that failed is for staff, who pay it back again or book it out.
 */
import { getTenantDb, platformApi, type TenantDb } from '@erp/db';
import Stripe from 'stripe';
import { createStripeClient } from '../../billing/stripe.ts';
import { type Reader, readFunding } from './book.ts';
import { everyCharge, unpaidCharges, unsettledVoids } from './charges.ts';
import { type FundsDeps, fundsActor } from './deps.ts';
import { isFailure } from './failure.ts';
import { beginRefunds, continueRefund, refundableMinor } from './refund.ts';
import { openRefunds } from './refund-rows.ts';
import { settleOne } from './set-budget.ts';
import { isSpendOpen } from './spend.ts';
import { stopFunds } from './stop.ts';
import { syncInvoice } from './sync.ts';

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

/**
 * Ends what can still be paid and books what Stripe knows. The refunds go one by one: one that was
 * made for another invoice than the one its charge holds is not found by reading that invoice.
 */
async function followStripe(db: TenantDb, deps: FundsDeps): Promise<void> {
  for (const row of await db.read(unsettledVoids)) await settleOne(db, row, deps);
  for (const { stripeInvoiceId } of await db.read(everyCharge)) {
    if (stripeInvoiceId !== null) await syncInvoice(stripeInvoiceId, deps);
  }
  for (const { id } of await db.read((tx) => openRefunds(tx))) await continueRefund(db, id, deps);
}

const isRefundUnderWay = async (db: TenantDb): Promise<boolean> =>
  (await db.read((tx) => openRefunds(tx))).length > 0;

/** One step towards the end; answers why it is not reached yet, or null. */
async function settle(db: TenantDb, deps: FundsDeps): Promise<FundsNotSettledReason | null> {
  // First, since the 7 and the 35 days count from the stop.
  if (await db.read(isCollecting)) {
    await stopFunds(db, fundsActor(), { refundNow: true }, deps);
  }
  await followStripe(db, deps);
  const now = deps.now?.() ?? new Date();
  // Before lead finding, which closes its month when it is asked.
  if (await db.read((tx) => isSpendOpen(tx, now))) return 'advertising_not_settled';
  // Asks lead finding also when nothing goes back.
  const { isShareOpen } = await beginRefunds(db, fundsActor(), 'deleted', deps);
  if (isShareOpen) return 'advertising_not_settled';
  const isOpen = (await isRefundUnderWay(db)) || (await refundableMinor(db)) > 0;
  return isOpen ? 'advertising_refund_open' : null;
}

/**
 * Settles the advertising money of a tenant that is to be deleted, or throws `FundsNotSettledError`.
 * Safe to call any number of times; what one call has done stays done. A tenant that never had such
 * money passes without a call to Stripe, and so does one that is gone already: a deletion may be run
 * again.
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
