// The rows the tests of the purchasing tables start from (migrations 1701 and 1702; track T17O):
// draft, placed and cancelled orders, draft, posted and reversed receipts, each with its line. What
// a statement answers and the setting of the system's writes are support.ts beside it.
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { tenantRows } from '../tenant-rows.ts';
import { DAY, documentWrite, fullRow, must, outcome, put } from './support.ts';

/** The four tables, each document table before its lines. */
export const PURCHASE_TABLES = [
  'rt_purchase_order',
  'rt_purchase_order_line',
  'rt_purchase_receipt',
  'rt_purchase_receipt_line',
] as const;
export type PurchaseTable = (typeof PURCHASE_TABLES)[number];
export type PurchaseDocument = 'rt_purchase_order' | 'rt_purchase_receipt';

/** The line table of a document table and the column that names the document. */
export const LINES = {
  rt_purchase_order: { table: 'rt_purchase_order_line', column: 'order_id' },
  rt_purchase_receipt: { table: 'rt_purchase_receipt_line', column: 'receipt_id' },
} as const;

/** A draft that a user could have written, dated `DAY`; answers its id. */
export async function draftPurchase(
  c: SqlRunner,
  table: PurchaseDocument,
  tenantId: string,
  over: JsonObject = {},
): Promise<string> {
  const row: JsonObject = { ...(tenantRows[table]?.(tenantId).row as JsonObject), ...over };
  await put(c, table, row);
  return String(row.id);
}

/** A line of the document that a user could have written, not inserted. */
export const lineRow = (
  table: PurchaseDocument,
  tenantId: string,
  documentId: string | null,
  over: JsonObject = {},
): JsonObject => ({
  ...(tenantRows[LINES[table].table]?.(tenantId).row as JsonObject),
  [LINES[table].column]: documentId,
  ...over,
});

/** What placing an order or posting a receipt as the system does answers; the setting is off after. */
export async function postPurchase(
  c: SqlRunner,
  table: PurchaseDocument,
  id: string,
  entityId: string,
  number = `P-${newId()}`,
): Promise<string> {
  await documentWrite(c, true);
  const got = await outcome(
    c,
    `update tenant.${table} set status = 'posted', legal_entity_id = $2::uuid, number = $3,
        posted_at = now() where id = $1::uuid`,
    [id, entityId, number],
  );
  await documentWrite(c, false);
  return got;
}

export interface PurchaseIds {
  document: string;
  line: string;
}

/**
 * An order or a receipt with a line, a value in every column, posted (and reversed) by the steps of
 * the system. It leaves the setting off.
 */
export async function closedPurchase(
  c: SqlRunner,
  table: PurchaseDocument,
  tenantId: string,
  entityId: string,
  state: 'posted' | 'reversed' = 'posted',
  over: { document?: JsonObject; line?: JsonObject } = {},
): Promise<PurchaseIds> {
  await documentWrite(c, true);
  const document = await fullRow(c, table, tenantId, {
    legal_entity_id: entityId,
    status: 'draft',
    number: `P-${newId()}`,
    [table === 'rt_purchase_order' ? 'order_date' : 'receipt_date']: DAY,
    ...over.document,
  });
  await put(c, table, document);
  const own = LINES[table];
  const line = await fullRow(c, own.table, tenantId, {
    [own.column]: document.id as string,
    // `goods` is the default of these tables, and no column is to hold its default.
    ...(table === 'rt_purchase_order' ? { supply: 'services' } : {}),
    ...over.line,
  });
  await put(c, own.table, line);
  for (const status of state === 'posted' ? ['posted'] : ['posted', 'reversed']) {
    await must(c, `update tenant.${table} set status = $2 where id = $1::uuid`, [
      document.id,
      status,
    ]);
  }
  await documentWrite(c, false);
  return { document: String(document.id), line: String(line.id) };
}
