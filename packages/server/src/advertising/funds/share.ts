/**
 * The share of lead finding in a tenant's budget (track TADY, Q41.529, contract section 17.2). The
 * only file of this track that calls the port. The caller holds `ads_funding` (`lockFunding`).
 */
import { platformApi, type TenantWriteTx } from '@erp/db';
import { type BudgetSharePort, budgetShare } from '../share-port.ts';
import { monthOf, nextMonth } from './amounts.ts';
import type { Reader } from './book.ts';
import type { FundsDeps } from './deps.ts';

/** The feature key of lead finding, as text: part 39 defines it. */
const FINDER_KEY = 'finder.core';

export interface ShareView {
  claimedMinor: number;
  openMinor: number;
}

/** The port belongs to another track: an answer that is no amount must not size a charge. */
async function ask(port: BudgetSharePort, tx: TenantWriteTx, months: string[]): Promise<ShareView> {
  const answer = await port.view(tx, months);
  for (const member of ['claimedMinor', 'openMinor'] as const) {
    const minor: unknown = answer?.[member];
    if (typeof minor !== 'number' || !Number.isSafeInteger(minor) || minor < 0) {
      throw new TypeError(`advertising funds: ${member} of the budget share is no amount`);
    }
  }
  return answer;
}

/**
 * The months of `view`'s `openMinor`: the present and the next one in UTC. The one place to put
 * the helper of the ad spend track (TADS) in, once it exists.
 */
export function shareMonths(now: Date): string[] {
  const month = monthOf(now);
  return [month, nextMonth(month)];
}

/**
 * What lead finding claims of this month and keeps open over all months; 0 and 0 without a port. A
 * negative or unsafe answer throws.
 *
 * `claimedMinor` is asked with the present month alone: the port answers the highest claim over the
 * months it is given, so a larger share that begins next month would make advertising's part of
 * this month look smaller, and the next charge would be too low.
 */
export async function shareView(tx: TenantWriteTx, now: Date): Promise<ShareView> {
  const port = budgetShare();
  if (!port) return { claimedMinor: 0, openMinor: 0 };
  const { claimedMinor } = await ask(port, tx, [monthOf(now)]);
  const { openMinor } = await ask(port, tx, shareMonths(now));
  return { claimedMinor, openMinor };
}

/**
 * Whether the tenant has the feature key of lead finding. Read it before the transaction, as
 * `fundsOn`. A closed tenant counts too: its letters were sent.
 */
export async function hasFinderKey(
  tenantId: string,
  deps: Pick<FundsDeps, 'platform'> = {},
): Promise<boolean> {
  const runtime = await (deps.platform ?? platformApi()).tenant_runtime(tenantId);
  return runtime?.features.includes(FINDER_KEY) ?? false;
}

/**
 * Whether lead finding may have a part in the tenant's money: a port is registered, or the ledger
 * holds a `shared` row, or the tenant has the key (`hasFinderKey`).
 */
export async function hasShare(tx: Reader, hasKey: boolean): Promise<boolean> {
  if (budgetShare() || hasKey) return true;
  const rows = await tx.query(
    `select 1 from tenant.ads_funds where tenant_id = $1::uuid and kind = 'shared' limit 1`,
    [tx.tenantId],
  );
  return rows.length > 0;
}

/**
 * Has lead finding book what it used; `open` while something is still under way. Without a port it
 * is `open` too when `hasShare` says yes: then this process forgot to register, and money for
 * letters already sent would be paid back.
 */
export async function settleShare(tx: TenantWriteTx, hasKey: boolean): Promise<'settled' | 'open'> {
  const port = budgetShare();
  if (!port) return (await hasShare(tx, hasKey)) ? 'open' : 'settled';
  const answer = await port.settle(tx);
  if (answer !== 'settled' && answer !== 'open') {
    throw new TypeError('advertising funds: the budget share neither settled nor is open');
  }
  return answer;
}
