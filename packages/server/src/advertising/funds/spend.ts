/**
 * Booking the settled spending of an advertising account's day (track TADY, Q41.505). The rows of
 * a day are found by account and day, so the same total twice writes nothing.
 */
import type { TenantWriteTx } from '@erp/db';
import { bookEntry, lockFunding, readMinor } from './book.ts';
import { planSpend } from './ledger.ts';
import type { SpendInput, SpendState } from './types.ts';

// The `absorbed` rows of the day carry its account and day too, and are no spending.
const BOOKED = `select count(*)::int as "rows", -coalesce(sum(media_minor), 0) as "booked",
    min(currency) as "currency"
  from tenant.ads_funds
  where tenant_id = $1::uuid and account_id = $2 and day = $3::date
    and kind in ('spent', 'corrected')`;

async function readBooked(tx: TenantWriteTx, { accountId, day }: SpendInput): Promise<SpendState> {
  const [row] = await tx.query(BOOKED, [tx.tenantId, accountId, day]);
  if (!row) throw new Error('advertising funds: what is booked of the day is missing');
  return {
    rows: Number(row.rows),
    bookedMinor: readMinor(row.booked),
    currency: row.currency as string | null,
  };
}

/**
 * Books the settled total of one account's day inside the caller's transaction: the first time as
 * `spent`, also 0, later only the difference as `corrected`. Another currency throws `LedgerError`.
 */
export async function bookSpend(tx: TenantWriteTx, input: SpendInput): Promise<void> {
  // Before reading what is booked: two totals of one day at the same moment would both be first.
  await lockFunding(tx);
  const entry = planSpend(await readBooked(tx, input), input);
  if (entry) await bookEntry(tx, entry);
}
