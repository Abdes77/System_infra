// The live record count of each `json` record type of the running tenant (docs/design/part-02.md
// 2.17): what the job `records.counts` writes into `tenant.record_counts`. The record table is
// named through the seam (`jsonRecordTable`), so the count follows the tenant's layout; typed
// types keep their own tables and are not counted.
import type { SqlRunner, TenantReadTx, TenantWriteTx } from '@erp/db';
import type { RecordTypeDef } from '../contract.ts';
import { jsonRecordTable, tableOf } from './get.ts';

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

/**
 * Inside a tenant transaction: the JSON columns over the row alias `r` that hold custom values of a
 * type by field id: a typed type has `extra`, the split layout keeps long texts in `data_long`.
 */
export function valueStores(type: RecordTypeDef): string[] {
  if (type.storage !== 'json') return ['r.extra'];
  return tableOf(type) === 'tenant.records_v2' ? ['r.data', 'r.data_long'] : ['r.data'];
}

/**
 * Inside a tenant transaction: the ids of `fieldIds` for which some record of `type`, deleted ones
 * too (they can be restored), holds a value. For a field that is not live, so it reads the stored
 * custom values by their id (`valueStores`). Answers no value and no record id.
 */
export async function fieldsWithValues(
  tx: SqlRunner & { readonly tenantId: string },
  type: RecordTypeDef,
  fieldIds: readonly string[],
): Promise<string[]> {
  if (fieldIds.length === 0) return [];
  const table = tableOf(type);
  const stores = valueStores(type);
  const rows = await tx.query(
    `select f.id from unnest($2::text[]) as f(id)
      where exists (select 1 from ${table} r
                     where r.tenant_id = $1::uuid
                       ${type.storage === 'json' ? 'and r.type_id = $3::uuid' : 'and $3::uuid is not null'}
                       and (${stores.map((c) => `coalesce(${c} -> f.id, 'null') <> 'null'`).join(' or ')}))`,
    [tx.tenantId, fieldIds, type.id],
  );
  return rows.map((r) => String(r.id)).sort();
}
