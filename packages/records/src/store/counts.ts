// The live record count of each `json` record type of the running tenant (docs/design/part-02.md
// 2.17): what the job `records.counts` writes into `tenant.record_counts`. The record table is
// named through the seam (`jsonRecordTable`), so the count follows the tenant's layout; typed
// types keep their own tables and are not counted.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { jsonRecordTable } from './get.ts';

/** The live records of one `json` type of the tenant. */
export interface LiveCount {
  typeId: string;
  count: number;
}

/**
 * Inside a tenant transaction: the number of live records (`deleted_at is null`) per type id, for
 * every type that has one, ordered by type id. A type without a live record is absent. One
 * statement; the tenant id in its condition keeps it to the tenant's one part in the split layout
 * (and the row policy keeps it to the tenant in any layout).
 */
export async function countLiveByType(tx: TenantReadTx | TenantWriteTx): Promise<LiveCount[]> {
  const rows = await tx.query<{ type_id: string; n: string }>(
    `select r.type_id::text as type_id, count(*)::text as n
       from ${jsonRecordTable()} r
      where r.tenant_id = $1::uuid and r.deleted_at is null
      group by r.type_id
      order by r.type_id`,
    [tx.tenantId],
  );
  return rows.map((r) => ({ typeId: r.type_id, count: Number(r.n) }));
}
