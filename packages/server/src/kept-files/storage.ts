// Whether a workspace has room for more kept files, from the real sum and not the daily figure
// (docs/design/part-40-settings.md 4.2, P23).
import type { TenantDb } from '@erp/db';
import type { QuotaContext, QuotaRefusal } from '../limits/quota.ts';

/** The refusal of the storage limit when `add` more bytes would pass it, or null. */
export async function storageLeft(
  _ctx: QuotaContext,
  _db: TenantDb,
  _add: number,
): Promise<QuotaRefusal | null> {
  throw new Error('kept-files: not built (TIMPFBS04)');
}
