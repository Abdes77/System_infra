// The prepaid advertising money a deletion waits for (track TADY, autobuild/SPEC.md Q41.522): while the
// customer's money is with us, or an invoice of it can still be paid, the rows that say so may not go. The
// engine settles it (`settleFundsForDeletion` of `@erp/server`): it ends collection, reads what Stripe
// knows and pays back what is left, a slice at a time. The deletion calls it in `check`, before anything
// is cancelled at Stripe, and again right before its line; `fundsUnsettled` asks the database alone, in
// the transaction that ends the tenant's writes. A `TenantReachOffError` goes through (track T12H): this
// process does not open the tenant's database, so nothing is known of the money; the tick leaves the
// operation to a host that does, no attempt used and no hour waited.
import { TenantReachOffError } from '@erp/db';
import {
  FundsNotSettledError,
  type FundsNotSettledReason,
  hasFunds,
  settleFundsForDeletion,
} from '@erp/server';
import { scrubError } from '@erp/server/adapters';

/**
 * How long a deletion waits before it asks again. The engine counts an invoice as read for 7 days
 * (`READ_DAYS`), so a tenant with more invoices than one slice can read gets through in 168 calls.
 */
export const DELETE_FUNDS_WAIT_MS = 3_600_000;
/** Settled money is not asked for again at Stripe for so long: the closing asks the database. */
export const FUNDS_FRESH_MS = 3_600_000;
/** What a call has begun when its time is over ends within this. */
export const FUNDS_RESERVE_MS = 2_500;
/**
 * A slice with less time than this does not begin to settle: the engine says "not settled" also when only its
 * time was over, and then the deletion waits an hour for nothing. The slice says `more`, keeps no checkpoint, and
 * whoever has the time takes it: the worker's loops, the pass of a request, the lifecycle tick of the cron route.
 * `fundsTimeMs` has the exception.
 */
export const FUNDS_FAIR_MS = 8_000;
/** The least a call gets anywhere with. */
export const FUNDS_LEAST_MS = FUNDS_RESERVE_MS + 1_000;

/**
 * How much time a slice at `now` needs to begin with the money of this deletion: `FUNDS_FAIR_MS`. But where no
 * worker runs and the cron route is busy at every call nobody ever has that. So one that was due and got no
 * further for as long as it would wait anyway begins with `FUNDS_LEAST_MS`. All three times are of the
 * platform database's clock.
 */
export function fundsTimeMs(
  now: Date,
  { notBefore, checkpointAt }: { notBefore: string; checkpointAt: string | null },
): number {
  const since = Math.max(
    Date.parse(notBefore),
    checkpointAt === null ? 0 : Date.parse(checkpointAt),
  );
  return now.getTime() - since > DELETE_FUNDS_WAIT_MS ? FUNDS_LEAST_MS : FUNDS_FAIR_MS;
}

/** Why the money holds the deletion, and whether Stripe or the database gave no answer. */
export interface FundsHold {
  reason: FundsNotSettledReason;
  unanswered: boolean;
}

/**
 * Whether there may be anything to settle, so that a tenant without such money is held up by nothing,
 * however short the slice. No answer is not "none".
 */
export async function mayHaveFunds(tenantId: string): Promise<boolean> {
  try {
    return await hasFunds(tenantId);
  } catch (error) {
    if (error instanceof TenantReachOffError) throw error;
    console.error(`lifecycle: funds.unread tenant ${tenantId} ${scrubError(error)}`);
    return true;
  }
}

/**
 * One slice of settling: null when nothing of the money is left, else why the deletion has to wait. It
 * throws a `TenantReachOffError` alone: whatever else goes wrong here, the money is not known to be
 * settled, and that is a reason to wait and to be asked again, never one to fail or to go on.
 */
export async function settleFunds(tenantId: string, sliceMs: number): Promise<FundsHold | null> {
  try {
    await settleFundsForDeletion(tenantId, {}, { sliceMs });
    return null;
  } catch (error) {
    if (error instanceof TenantReachOffError) throw error;
    if (error instanceof FundsNotSettledError) {
      const unanswered = error.cause !== undefined;
      if (unanswered) {
        const cause = scrubError(error.cause);
        console.error(`lifecycle: funds.unanswered tenant ${tenantId} ${cause}`);
      }
      return { reason: error.reason, unanswered };
    }
    console.error(`lifecycle: funds.unsettled tenant ${tenantId} ${scrubError(error)}`);
    return { reason: 'advertising_not_settled', unanswered: true };
  }
}
