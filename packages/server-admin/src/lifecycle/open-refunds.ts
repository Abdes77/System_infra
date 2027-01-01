// The refunds a deletion waits for (track TWS9-F1, autobuild/archive/TWS9F1/SPEC.md Q45.915 to
// Q45.919): while one was asked for and nobody knows what became of it, the rows that say so may not
// go, for then nobody could ever find out. The deletion asks in `check`, and once more in the
// transaction that ends the tenant's writes, where no refund can be asked for or settled any more.
import { authDb, getTenantDb, TenantReachOffError, type TenantReadTx, tenantIsOpen } from '@erp/db';
import { scrubError } from '@erp/server/adapters';
import { CANCELLED_BY_STAFF } from '@erp/server/payments/settling';
import { LifecycleError, removalSealedSql } from './operations.ts';

/**
 * A refund that staff cancelled still counts for this long: another process may have sent it at that
 * very moment, and what that one finds has to be stored. No sender goes on for longer than its 20
 * seconds, and the look that the cancel plans comes within minutes.
 */
export const CANCEL_SETTLES_MINUTES = 15;
/** How long a deletion waits before it asks again. */
export const DELETE_REFUND_WAIT_MS = 3_600_000;

/** How many refunds of the tenant hold its deletion. One read, by the indexes of 4533. */
export async function openRefunds(tx: Pick<TenantReadTx, 'query' | 'tenantId'>): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `select ((select count(*) from tenant.payment_refunds
               where tenant_id = $1::uuid and state = 'asked')
           + (select count(*) from tenant.payment_refunds
               where tenant_id = $1::uuid and state = 'failed' and error_code = $2
                 and provider_refund_id is null
                 and updated_at > now() - make_interval(mins => $3::int)))::int as n`,
    [tx.tenantId, CANCELLED_BY_STAFF, CANCEL_SETTLES_MINUTES],
  );
  // Never read a missing answer as "none".
  if (typeof row?.n !== 'number') throw new Error('open refunds: no answer');
  return row.n;
}

/**
 * `openRefunds` of a tenant from its own database. A tenant that never had a payment account has no
 * payment, so its database is not asked: such an account keeps its row until the tenant is deleted.
 * Without an answer it throws `refunds_unreadable`: nothing is removed, and the tick tries again. A
 * `TenantReachOffError` goes through: the tick then leaves the operation to a host that reaches the
 * database, no attempt used.
 */
export async function openRefundsOf(tenantId: string): Promise<number> {
  const [account] = await authDb('admin').query(
    'select 1 as one from platform.payment_accounts where tenant_id = $1::uuid limit 1',
    [tenantId],
  );
  if (account === undefined) return 0;
  try {
    return await getTenantDb(tenantId).read(openRefunds);
  } catch (error) {
    if (error instanceof TenantReachOffError) throw error;
    console.error(`lifecycle: refunds.unreadable tenant ${tenantId} ${scrubError(error)}`);
    throw new LifecycleError('refunds_unreadable');
  }
}

/**
 * Whether a deletion of the tenant, not cancelled, closed its database for good (`removalSealedSql`):
 * an earlier one, or the one that asks, as its saved cursor says. Having come to the line is no proof.
 */
export async function sealedOnce(tenantId: string): Promise<boolean> {
  const rows = await authDb('admin').query(
    `select 1 as one from platform.tenant_operations o
      where o.tenant_id = $1::uuid and ${removalSealedSql('o')} limit 1`,
    [tenantId],
  );
  return rows.length > 0;
}

/**
 * Whether a deletion of the tenant closed its database for good, and it still is closed. No refund of it
 * can be settled or cancelled any more, so waiting for one would never end. One that staff opened again
 * since is asked in full, and so is one whose database no deletion ever closed (a move; it refuses a
 * tenant that a deletion began to remove).
 */
export async function sealedByDeletion(tenantId: string): Promise<boolean> {
  return (await sealedOnce(tenantId)) && !(await tenantIsOpen(tenantId));
}
