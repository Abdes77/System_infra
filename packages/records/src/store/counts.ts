// The live record count of each `json` record type of the running tenant (docs/design/part-02.md
// 2.17): what the job `records.counts` writes into `tenant.record_counts`. The record table is
// named through the seam (`jsonRecordTable`), so the count follows the tenant's layout; typed
// types keep their own tables and are not counted. Beside it the live records of a tenant over every
// table, counted no further than a small limit (`countLiveUpTo`).
import type { SqlRunner, TenantReadTx, TenantWriteTx } from '@erp/db';
import type { RecordTypeDef, SchemaView } from '../contract.ts';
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
 * Inside a tenant transaction: its live records over the record types of `schema`, now, counted no
 * further than `atMost`: a tenant that has more answers `atMost`. With the published schema it is the number
 * the nightly measure writes as `records` (`usage-sweep.ts`): every record that is not deleted, of
 * every type the configuration has, lines of documents included; records of a type it no longer has
 * are not among them. No access rule is asked: it answers one number and names no record. One
 * statement over the index of live records (`records_type_idx` and its twins), which stops at
 * `atMost` entries. For a small limit that must hold exactly (design part 42, 4.4).
 */
export async function countLiveUpTo(
  tx: TenantReadTx | TenantWriteTx,
  schema: SchemaView,
  atMost: number,
): Promise<number> {
  if (!Number.isSafeInteger(atMost) || atMost < 0) {
    throw new RangeError('countLiveUpTo: a whole number of 0 or more');
  }
  if (atMost === 0 || schema.types.length === 0) return 0;
  const byTable = new Map<string, string[]>();
  for (const type of schema.types) {
    const table = tableOf(type);
    byTable.set(table, [...(byTable.get(table) ?? []), type.id]);
  }
  const params: unknown[] = [tx.tenantId, atMost];
  const parts = [...byTable].map(([table, typeIds]) => {
    params.push(typeIds);
    return `(select 1 from ${table} r
              where r.tenant_id = $1::uuid and r.type_id = any($${params.length}::uuid[])
                and r.deleted_at is null limit $2::bigint)`;
  });
  // One table is bounded by its own part; the sum of several is bounded again.
  const [only] = parts;
  const live =
    only !== undefined && parts.length === 1
      ? only
      : `(select 1 from (${parts.join(' union all ')}) each limit $2::bigint)`;
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from ${live} live`,
    params,
  );
  if (row === undefined) throw new Error('countLiveUpTo: the database answered no number');
  return Number(row.n);
}

/**
 * Inside a tenant transaction: the ids of `fieldIds` for which some record of `type`, deleted ones
 * too (they can be restored), holds a value. For a field that is not live, so it reads the stored
 * custom values by their id; a typed type keeps them in `extra`, the split layout long texts in
 * `data_long`. Answers no value and no record id.
 */
export async function fieldsWithValues(
  tx: SqlRunner & { readonly tenantId: string },
  type: RecordTypeDef,
  fieldIds: readonly string[],
): Promise<string[]> {
  if (fieldIds.length === 0) return [];
  const table = tableOf(type);
  const stores =
    type.storage !== 'json'
      ? ['r.extra']
      : table === 'tenant.records_v2'
        ? ['r.data', 'r.data_long']
        : ['r.data'];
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
