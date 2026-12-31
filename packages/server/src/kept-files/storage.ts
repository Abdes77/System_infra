// Whether a workspace has room for more kept files, from the real sum and not the daily figure
// (docs/design/part-40-settings.md 4.2, P23).
import type { TenantDb } from '@erp/db';
import { KEEPS_BYTES } from '../files/stored.ts';
import {
  type QuotaContext,
  type QuotaRefusal,
  type QuotaUsageCache,
  quotaRefusal,
  STORAGE_BYTES,
} from '../limits/quota.ts';
import { INTAKE_FILE_KIND } from './keep.ts';

/**
 * The bytes the workspace stores at this moment: what the daily figure counts (`usage-sweep.ts`)
 * and the kept files still `uploading`, whose bytes a job is about to write or has written.
 */
async function storedBytes(db: TenantDb): Promise<number> {
  const [row] = await db.read((tx) =>
    tx.query<{ bytes: string | number }>(
      `select coalesce(sum(size), 0)::bigint as bytes from tenant.file_objects
        where tenant_id = $1::uuid and ${KEEPS_BYTES}
          and (status <> 'uploading' or kind = $2)`,
      [tx.tenantId, INTAKE_FILE_KIND],
    ),
  );
  return Number(row?.bytes ?? 0);
}

/** A usage "cache" that keeps nothing: every question reads the sum again. */
const usageOfNow = (db: TenantDb): QuotaUsageCache => ({
  async usageNow() {
    const latest = await storedBytes(db);
    const latestDay = new Date().toISOString().slice(0, 10);
    return { [STORAGE_BYTES.metric]: { latest, latestDay, monthSum: latest } };
  },
  note() {},
});

/**
 * The refusal of the storage limit when `add` more bytes would pass it, or null: `quotaRefusal`
 * decides, so without a limit and where the limits only observe the answer is null, and an `add`
 * of 0 is refused only when the workspace is over its limit already. A `cache` in `ctx` is not
 * used.
 */
export async function storageLeft(
  ctx: QuotaContext,
  db: TenantDb,
  add: number,
): Promise<QuotaRefusal | null> {
  if (ctx.tenantId !== db.tenantId) {
    throw new TypeError('kept-files: the limits and the database are of two workspaces');
  }
  return quotaRefusal({ ...ctx, cache: usageOfNow(db) }, STORAGE_BYTES.key, add);
}
