// Whether the rows of the tables a deletion keeps (`RETAINED_ON_DELETION`) are still those it wrote to
// their files (track TWS9-F1). They are written in the phase `retain`, and until the line the tenant
// still takes writes: a refund that is settled changes a row that was written already. So their
// standing is read before the first of them, and compared in the transaction that ends the writes.
import type { TenantReadTx } from '@erp/db';
import { type RetainedTable, tableRowSource } from './retained.ts';

/** How often the rows are written before a deletion fails whose rows changed each time. */
export const KEPT_ROWS_PASSES = 3;
/** The code it fails with. */
export const KEPT_ROWS_CHANGED = 'kept_rows_changed';

/** The standing of each table by its name. */
export type Standing = Record<string, string>;

/**
 * How many rows of the tenant each table holds, and a sum over every row: its id, the time it was last
 * changed and what is kept of it. The latest such time alone would not do: it is the beginning of a
 * transaction, and one that began earlier may commit later. Nor would the times of all rows: the
 * recalculation of stored formulas (`writeComputed` of `@erp/records`) writes a column and leaves
 * `updated_at` as it is. The hash of a row does not depend on the settings of the connection.
 */
export async function standingOf(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  tables: readonly RetainedTable[],
): Promise<Standing> {
  const out: Standing = {};
  for (const table of tables) {
    const { relation, id } = tableRowSource(table);
    const [row] = await tx.query<{ standing: string }>(
      `select count(*)::text || ':' || coalesce(sum(hashtextextended(
                a."${id}"::text || '@' || extract(epoch from a."${table.changed}")::text
                  || '@' || hash_record_extended(a, 0)::text, 0)), 0)::text
              as standing
         from ${relation} a where a.tenant_id = $1::uuid`,
      [tx.tenantId],
    );
    if (typeof row?.standing !== 'string') throw new Error('kept tables: no answer');
    out[table.table] = row.standing;
  }
  return out;
}

/** Whether both name the same standing of every table of `tables`; one that is missing is another. */
export const sameStanding = (
  tables: readonly RetainedTable[],
  before: Standing | null,
  now: Standing,
): boolean =>
  tables.every(({ table }) => now[table] !== undefined && before?.[table] === now[table]);
