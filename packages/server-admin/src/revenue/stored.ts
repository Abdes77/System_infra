// Which invoices of Stripe have their rows already, for whoever goes over a list of them.
import type { SqlRunner } from '@erp/db';
import { REVENUE_BATCH } from '@erp/server';

/**
 * Those of the invoices that are stored. A whole number of full batches may be an invoice of many
 * lines whose writing was cut off between two of them: it is read again.
 */
export async function storedInvoices(
  db: SqlRunner,
  invoices: readonly (string | null)[],
): Promise<Set<string | null>> {
  const ids = invoices.filter((id) => id !== null);
  if (ids.length === 0) return new Set();
  const rows = await db.query<{ id: string }>(
    `select source_id as id from platform.revenue_entries
      where source = 'invoice' and source_id = any($1::text[])
      group by source_id having count(*) % $2::int <> 0`,
    [ids, REVENUE_BATCH],
  );
  return new Set(rows.map((row) => row.id));
}
