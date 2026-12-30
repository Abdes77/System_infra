/**
 * The end of collection in a closed workspace (track TADY, finding 1 of the merge review). Its money
 * can buy nothing any more, so it goes back as after a stop with `refundNow`: 7 days later, by the
 * daily closing job, without staff and without a deletion.
 */
import { platformApi, type TenantDb, type TenantWriteTx } from '@erp/db';
import { type FundingRow, lockFunding, type Reader, readFunding } from './book.ts';
import { hasMoney, isCollecting } from './deletion.ts';
import { changeFunds, type FundsDeps, fundsActor } from './deps.ts';
import { windDown } from './stop.ts';

/** Whether collection still has to end: it runs, never ended, or something can still be paid. */
const isToEnd = async (db: Reader, funding: FundingRow): Promise<boolean> =>
  funding.renew || ((await hasMoney(db)) && (await isCollecting(db)));

const isClosed = async (tenantId: string, { platform }: FundsDeps): Promise<boolean> =>
  (await (platform ?? platformApi()).tenant_runtime(tenantId))?.status === 'closed';

/**
 * Ends collection of a closed tenant, once. True when it ended now; the caller then settles the
 * voids with Stripe. A tenant that was opened again meanwhile is left as it is: the closing is asked
 * for after the funding row was read, and a budget set since then has another `agreedAt`.
 */
export async function endAfterClosing(
  db: TenantDb,
  clock: () => Date,
  deps: FundsDeps,
): Promise<boolean> {
  const seen = await db.read(async (tx) => {
    const funding = await readFunding(tx);
    return funding && (await isToEnd(tx, funding)) ? funding : null;
  });
  if (!seen || !(await isClosed(db.tenantId, deps))) return false;

  // Decided again under the lock: another worker, staff or a deletion may have come first.
  const isStill = async (tx: TenantWriteTx, funding: FundingRow) =>
    funding.agreedAt?.getTime() === seen.agreedAt?.getTime() && (await isToEnd(tx, funding));
  const events = await changeFunds(db, fundsActor(), {
    action: 'advertising.funds.closed_ended',
    apply: async (tx) =>
      (await isStill(tx, await lockFunding(tx))) ? windDown(tx, clock(), 7) : [],
    audit: (written) => ({ ended: written.length > 0 }),
    events: (written) => written,
  });
  return events.length > 0;
}
