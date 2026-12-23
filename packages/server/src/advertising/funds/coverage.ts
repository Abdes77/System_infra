/**
 * What of the budget is paid, for lead finding (track TADY, Q41.529, contract section 17.3). It
 * locks nothing: a caller that decides by it holds `ads_funding` (`lockFunding`).
 */
import { type Reader, readFunding } from './book.ts';
import { inForce, monthOf, PAID_FOR } from './charges.ts';

// Since the newest `first` that was paid for: a charge from before a stop covers nothing any more.
const LAST_MONTH = `select max(c.through_month) as "month" from tenant.ads_charges c
  where c.tenant_id = $1::uuid and ${PAID_FOR}
    and (c.created_at, c.id) >= (
      select c.created_at, c.id from tenant.ads_charges c
        where c.tenant_id = $1::uuid and c.purpose = 'first' and ${PAID_FOR}
        order by c.created_at desc, c.id desc limit 1)`;
const ONLY_ADJUSTED = `select coalesce(sum(media_minor), 0) > 0 and not exists (
      select 1 from tenant.ads_charges where tenant_id = $1::uuid) as "holds"
  from tenant.ads_funds where tenant_id = $1::uuid and kind = 'adjusted'`;

/**
 * The last month (`YYYY-MM`) that is paid; null when none is. Without a budget in force nothing is,
 * whatever an old charge says, but for a tenant that never had a charge and lives on money staff
 * put in: there it is the present month.
 */
export async function paidThrough(tx: Reader, now: Date = new Date()): Promise<string | null> {
  const funding = await readFunding(tx);
  if (funding && inForce(funding, now) !== null) {
    const [row] = await tx.query(LAST_MONTH, [tx.tenantId]);
    return (row?.month as string | null | undefined) ?? null;
  }
  const [row] = await tx.query(ONLY_ADJUSTED, [tx.tenantId]);
  return row?.holds === true ? monthOf(now) : null;
}
