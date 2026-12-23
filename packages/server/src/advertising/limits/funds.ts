// The money received for managed accounts (Q41.1133), read through the port of TADY. The port's
// months are UTC and ours the accounts': nothing here adds the two.
import type { SqlRunner, TenantWriteTx } from '@erp/db';
import { fundsPort } from '../funds-port.ts';
import { checkedMinor } from './money.ts';

/**
 * The money received, in `currency` (the budget's; null without a budget). Null, so that nothing
 * managed may spend: no port, nothing received yet, or another currency. It may be below 0 after a
 * dispute.
 *
 * The port's `view` locks `ads_funding`. The caller holds the tenant's lock (`lockSettings`) and the
 * months, and nothing that comes after the funding.
 */
export async function readFunds(
  tx: TenantWriteTx,
  currency: string | null,
): Promise<{ receivedMinor: number; currency: string } | null> {
  const funds = (await fundsPort()?.view(tx)) ?? null;
  if (funds === null || funds.currency !== currency) return null;
  if (!Number.isSafeInteger(funds.receivedMinor)) {
    throw new RangeError('the funds port gave no whole amount');
  }
  return { receivedMinor: funds.receivedMinor, currency: funds.currency };
}

/**
 * What managed accounts have spent by the last figures and nobody has booked yet: per account the
 * campaigns' figures of the days after `booked_through`. Closed accounts count. Managed accounts
 * have the currency of the funds.
 */
export async function notBookedMinor(tx: SqlRunner & { tenantId: string }): Promise<number> {
  const [row] = await tx.query<{ minor: string }>(
    `select coalesce(sum(f.spend_minor), 0)::text as minor
       from tenant.ads_accounts a
       join tenant.ads_figures f on f.tenant_id = a.tenant_id and f.account_id = a.id
      where a.tenant_id = $1::uuid and a.origin = 'managed' and f.level = 'campaign'
        and (a.booked_through is null or f.day > a.booked_through)`,
    [tx.tenantId],
  );
  return checkedMinor(Number(row?.minor), 'the figures not booked');
}

/** What is left to show: the port's figure less what is not booked yet, never below 0. */
export function leftMinor(summaryLeft: number, figuresNotBooked: number): number {
  return Math.max(0, summaryLeft - figuresNotBooked);
}
