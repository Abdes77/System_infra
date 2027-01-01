/**
 * The end of collection in a workspace that is over (track TADY, finding 1 of the merge review; track
 * TUI26, decision D14). Its money can buy nothing any more, so it goes back as after a stop with
 * `refundNow`: 7 days later, by the daily closing job, without staff and without a deletion.
 *
 * Over is a closed workspace, and one that was cancelled and that nobody can use any more, though it is
 * only shut: `gone_at` of `workspace_end`. One that is shut for a debt is not over, cancelled or not.
 */
import {
  type PlatformApi,
  platformApi,
  type TenantDb,
  type TenantRuntime,
  type TenantWriteTx,
} from '@erp/db';
import { type FundingRow, lockFunding, type Reader, readFunding } from './book.ts';
import { hasMoney, isCollecting } from './deletion.ts';
import { changeFunds, type FundsDeps, fundsActor } from './deps.ts';
import { windDown } from './stop.ts';

/** Whether collection still has to end: it runs, never ended, or something can still be paid. */
const isToEnd = async (db: Reader, funding: FundingRow): Promise<boolean> =>
  funding.renew || ((await hasMoney(db)) && (await isCollecting(db)));

/**
 * Whether the tenant is over, by the `runtime` the caller has read. Its status comes first: one that was
 * closed without a date has no `gone_at`, and `workspace_end` raises for one that has no row. An answer
 * that does not come is an error and never a yes.
 */
export async function isOver(
  tenantId: string,
  runtime: TenantRuntime | null,
  platform: PlatformApi,
): Promise<boolean> {
  if (runtime?.status !== 'active') return runtime?.status === 'closed';
  return (await platform.workspace_end(tenantId)).goneAt !== null;
}

const isOverNow = async (
  tenantId: string,
  { platform = platformApi() }: FundsDeps,
): Promise<boolean> => isOver(tenantId, await platform.tenant_runtime(tenantId), platform);

/**
 * Ends collection of a tenant that is over, once. True when it ended now; the caller then settles the
 * voids with Stripe. A tenant that was opened again or bought again meanwhile is left as it is: this is
 * asked after the funding row was read, and a budget set since then has another `agreedAt`.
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
  if (!seen || !(await isOverNow(db.tenantId, deps))) return false;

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
