// The live record count of each `json` record type of the running tenant (docs/design/part-02.md
// 2.17): what the job `records.counts` writes into `tenant.record_counts`. The record table is
// named through the seam (`jsonRecordTable`), so the count follows the tenant's layout; typed
// types keep their own tables and are not counted. A type whose records moved to a table of their
// own (docs/design/part-33.md 2.9) is counted there, and what it left in the shared table is not.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import { jsonRecordTable } from './get.ts';
import { movedPlacements } from './placement.ts';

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
  const live = 'r.tenant_id = $1::uuid and r.deleted_at is null';
  const moved = movedPlacements();
  let text = `select r.type_id::text as type_id, count(*)::text as n
       from ${jsonRecordTable()} r
      where ${live}
      group by r.type_id
      order by r.type_id`;
  const params: unknown[] = [tx.tenantId];
  if (moved.size > 0) {
    params.push([...moved.keys()]);
    const own = [...moved.values()].map(
      ({ table }, i) => `
     union all
     select ($2::uuid[])[${i + 1}], count(*) from tenant."${table}" r
      where ${live} and r.type_id = ($2::uuid[])[${i + 1}]
     having count(*) > 0`,
    );
    text = `select c.type_id::text as type_id, c.n::text as n from (
     select r.type_id, count(*) as n from ${jsonRecordTable()} r
      where ${live} and not (r.type_id = any($2::uuid[]))
      group by r.type_id${own.join('')}) c
      order by c.type_id`;
  }
  const rows = await tx.query<{ type_id: string; n: string }>(text, params);
  return rows.map((r) => ({ typeId: r.type_id, count: Number(r.n) }));
}
