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
 * days after `booked_through`, each as it will be booked and as the report shows it: the sum of the
 * campaigns, or the account's own figure where that is higher, because campaigns that are in no list
 * spend as well. Closed accounts count. Managed accounts have the currency of the funds.
 *
 * The accounts are read once, as two arrays: `core/keep.ts` tells why nothing is joined.
 */
export async function notBookedMinor(tx: SqlRunner & { tenantId: string }): Promise<number> {
  const [row] = await tx.query<{ minor: string }>(
    `with managed as materialized (
       select array_agg(id order by id) as ids,
              array_agg(coalesce(booked_through, '-infinity') order by id) as booked
         from tenant.ads_accounts where tenant_id = $1::uuid and origin = 'managed'
     ), days as (
       select greatest(sum(spend_minor) filter (where level = 'campaign'),
                       sum(spend_minor) filter (where level = 'account')) as spent
         from tenant.ads_figures
        where tenant_id = $1::uuid and level in ('campaign', 'account')
          and account_id = any((select ids from managed)::uuid[])
          and day > ((select booked from managed))[
                      array_position((select ids from managed), account_id)]
        group by account_id, day
     )
     select coalesce(sum(spent), 0)::text as minor from days`,
    [tx.tenantId],
  );
  return checkedMinor(Number(row?.minor), 'the figures not booked');
}

/** What is left to show: the port's figure less what is not booked yet, never below 0. */
export function leftMinor(summaryLeft: number, figuresNotBooked: number): number {
  return Math.max(0, summaryLeft - figuresNotBooked);
}
