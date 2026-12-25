// The rows of an invoice as this track reads and writes them (design part 15, 4.6): the document
// with its lines in one read transaction, and the values of its tax rows. The job, the posting and
// credits write tax rows through here only, so one key names a row everywhere. Server only; who
// may read is the policy that is passed.
import { isDeepStrictEqual } from 'node:util';
import type { Actor, TenantDb, TenantReadTx } from '@erp/db';
import {
  type AccessPolicy,
  createRecordStore,
  type Expr,
  type FieldValue,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type Sort,
} from '@erp/records';
import { toDecimalString } from '@erp/tax';
import { type ComputedInvoice, type ComputedRow, MAX_LINES } from './compute.ts';
import { columns, type InvoicingTypes } from './context.ts';
import { cellsOf } from './load.ts';

// ---------- reading ----------

/** A page of `store.list`. */
const PAGE = 200;
/**
 * The order in which the pages are asked for; the answer is turned round. It is a way around two
 * faults of the record store's lists. By id ascending, the store's own order, the database may run
 * the page's query again for every line of the workspace when its statistics of the table are older
 * than the workspace's lines. By `createdAt` a page would repeat or lose lines: a cursor holds
 * milliseconds, the column more. Once the store is repaired, this sort and the turning can go.
 */
const FROM_LAST: Sort[] = [{ field: 'id', dir: 'desc' }];

/** The rows of a line type of the invoice `id`, by id; one more than `MAX_LINES` at most. */
export async function rowsOf(
  store: Pick<RecordStore, 'list'>,
  type: RecordTypeDef,
  id: string,
): Promise<RecordRow[]> {
  const rows: RecordRow[] = [];
  let cursor: string | null = null;
  do {
    const limit = Math.min(PAGE, MAX_LINES + 1 - rows.length);
    const page = await store.list({
      typeId: type.id,
      filter: ofInvoice(type, id),
      sort: FROM_LAST,
      limit,
      ...(cursor === null ? {} : { cursor }),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor;
  } while (cursor !== null && rows.length <= MAX_LINES);
  return rows.reverse();
}

const ofInvoice = (type: RecordTypeDef, id: string): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field: columns(type).invoice_id as string }, right: { value: id } },
});

export interface ReadAs {
  schema: SchemaView;
  policy: AccessPolicy;
  actor: Actor;
}

/** A store whose reads all run on `tx`: no connection of their own. It cannot write. */
const storeOn = (tx: TenantReadTx, as: ReadAs): RecordStore =>
  createRecordStore({ ...as, db: { tenantId: tx.tenantId, read: (fn) => fn(tx) } });

export interface InvoiceDocument {
  header: RecordRow;
  /** One more than `MAX_LINES` at most: a longer document is refused, never computed in part. */
  lines: RecordRow[];
}

/** The invoice `id` with its lines in one read transaction; null when `policy` shows none. */
export async function readDocument(
  db: TenantDb,
  types: InvoicingTypes,
  as: ReadAs,
  id: string,
): Promise<InvoiceDocument | null> {
  return db.read(async (tx) => {
    const store = storeOn(tx, as);
    const [header] = await store.getMany(types.invoice.id, [id]);
    return header ? { header, lines: await rowsOf(store, types.line, header.id) } : null;
  });
}

/**
 * How many lines the invoice `id` has, on `tx`: asked before `readChildren`, which throws above
 * `MAX_LINES`. Under the document's lock the number stays what it is.
 */
export async function countLines(
  tx: TenantReadTx,
  types: InvoicingTypes,
  as: ReadAs,
  id: string,
): Promise<number> {
  const { groups } = await storeOn(tx, as).totals({
    typeId: types.line.id,
    filter: ofInvoice(types.line, id),
    measures: [{ fn: 'count' }],
    exactCount: true,
  });
  return Number(groups[0]?.values[0] ?? 0);
}

// ---------- writing ----------

/** Values by column as the system writes take them, by field id. */
export const valuesByField = (
  type: RecordTypeDef,
  values: Readonly<Record<string, FieldValue | null>>,
): Record<string, FieldValue | null> => {
  const ids = columns(type);
  return Object.fromEntries(
    Object.entries(values).map(([column, value]) => {
      const id = ids[column];
      if (id === undefined) throw new Error(`${type.key} has no field on ${column}`);
      return [id, value];
    }),
  );
};

/** Whether the row already holds `values` (by field id), so there is nothing to write. */
export const holds = (row: RecordRow, values: Record<string, FieldValue | null>): boolean =>
  Object.entries(values).every(([id, value]) => isDeepStrictEqual(row.values[id] ?? null, value));

/** A stored rate as the computation writes one: without trailing zeros. */
export const rateText = (rate: number | null): string | null =>
  rate === null ? null : toDecimalString(rate, 4);

/** What names a tax row of an invoice: one row per category and rate. */
export const taxRowKey = (row: { category: string; rate: string }): string =>
  `${row.category}:${row.rate}`;

/** `taxRowKey` of a stored row, for `replaceSystemRows`. */
export const storedTaxRowKey =
  (tax: RecordTypeDef) =>
  (row: RecordRow): string => {
    const cells = cellsOf(tax, row);
    return taxRowKey({
      category: cells.text('category') ?? '',
      rate: rateText(cells.number('rate')) ?? '',
    });
  };

/** The tax row of a draft; `textOf` gives its one exemption text. A posting adds the base amounts. */
export function taxRow(
  tax: RecordTypeDef,
  row: ComputedRow,
  currency: ComputedInvoice['currency'],
  textOf: (text: ComputedRow['exemptionText']) => string | null,
): { key: string; values: Record<string, FieldValue | null> } {
  return {
    key: taxRowKey(row),
    values: valuesByField(tax, {
      tax_code: row.taxCode,
      category: row.category,
      rate: Number(row.rate),
      taxable: { amount: row.taxable, currency },
      tax: { amount: row.tax, currency },
      exemption_code: row.exemptionCode,
      exemption_text: textOf(row.exemptionText),
    }),
  };
}
