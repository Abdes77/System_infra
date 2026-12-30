// The rows of an invoice as invoicing reads and writes them (design part 15, 4.6): the document
// with its lines in one read transaction, and the values of its tax rows. The job and the posting,
// of an invoice as of a credit note, make the values of tax rows here only, so one key names a row
// everywhere. Server only; who may read is the policy that is passed.
import { isDeepStrictEqual } from 'node:util';
import type { Actor, TenantDb, TenantReadTx } from '@erp/db';
import { isRate, normalizeRate } from '@erp/money';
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
import { normalizeValue } from '@erp/records/model';
import { toDecimalString } from '@erp/tax';
import { type BaseAmounts, baseAmounts } from './amounts.ts';
import { type ComputedInvoice, type ComputedRow, MAX_LINES } from './compute.ts';
import { columns, type InvoicingTypes } from './context.ts';
import { cellsOf, customerFields } from './load.ts';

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
  /** Only the rows on which this action of the store's policy holds too. */
  action?: string,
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
      ...(action === undefined ? {} : { action }),
      ...(cursor === null ? {} : { cursor }),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor;
  } while (cursor !== null && rows.length <= MAX_LINES);
  return rows.reverse();
}

/** Every row of `type` that `filter` takes, however many, by id. */
export async function everyRow(
  store: Pick<RecordStore, 'list'>,
  type: RecordTypeDef,
  filter: Expr,
): Promise<RecordRow[]> {
  const rows: RecordRow[] = [];
  let cursor: string | null = null;
  do {
    const next: string | null = cursor;
    const page = await store.list({
      typeId: type.id,
      filter,
      sort: FROM_LAST,
      limit: PAGE,
      ...(next === null ? {} : { cursor: next }),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return rows.reverse();
}

const ofInvoice = (type: RecordTypeDef, id: string): Expr => ({
  v: 1,
  root: { op: 'eq', left: { field: columns(type).invoice_id as string }, right: { value: id } },
});

/** The lines of the invoice `id` with a value on one of `held` (columns), however many, by id. */
export const linesHolding = (
  tx: TenantReadTx,
  { line }: InvoicingTypes,
  as: ReadAs,
  id: string,
  held: readonly string[],
): Promise<RecordRow[]> => {
  const args = held.map((column): Expr['root'] => {
    const field = columns(line)[column] as string;
    return { op: 'not', arg: { op: 'empty', arg: { field } } };
  });
  const root: Expr['root'] = { op: 'and', args: [ofInvoice(line, id).root, { op: 'or', args }] };
  return everyRow(storeOn(tx, as), line, { v: 1, root });
};

export interface ReadAs {
  schema: SchemaView;
  policy: AccessPolicy;
  actor: Actor;
}

/** A store whose reads all run on `tx`: no connection of their own. It cannot write. */
export const storeOn = (tx: TenantReadTx, as: ReadAs): RecordStore =>
  createRecordStore({ ...as, db: { tenantId: tx.tenantId, read: (fn) => fn(tx) } });

export interface InvoiceDocument {
  header: RecordRow;
  /** One more than `MAX_LINES` at most: a longer document is refused, never computed in part. */
  lines: RecordRow[];
}

/**
 * The invoice `id` with its lines in one read transaction, and what `beside` reads in the same one;
 * null when `policy` shows none, or none that is `wanted`: its lines are not read then.
 */
export async function readDocument<T = undefined>(
  db: TenantDb,
  types: InvoicingTypes,
  as: ReadAs,
  id: string,
  beside?: (tx: TenantReadTx, header: RecordRow) => Promise<T>,
  wanted: (header: RecordRow) => boolean = () => true,
): Promise<(InvoiceDocument & { beside: T | undefined }) | null> {
  return db.read(async (tx) => {
    const store = storeOn(tx, as);
    const [header] = await store.getMany(types.invoice.id, [id]);
    if (header === undefined || !wanted(header)) return null;
    const lines = await rowsOf(store, types.line, header.id);
    return { header, lines, beside: await beside?.(tx, header) };
  });
}

/**
 * What a posting reads of the invoice's customer, on `tx` and with every value: only to be held
 * against the same reading later, never shown or copied. Null without a customer.
 */
export async function customerOn(
  tx: TenantReadTx,
  types: InvoicingTypes,
  as: ReadAs,
  header: RecordRow,
): Promise<(FieldValue | null)[] | null> {
  const id = cellsOf(types.invoice, header).text('customer_id');
  if (types.customer === null || id === null) return null;
  const [row] = await storeOn(tx, as).getMany(types.customer.id, [id]);
  return row ? customerFields(types.customer).map((field) => row.values[field] ?? null) : null;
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

/** What a tax row says beside its base amounts, by column; `textOf` gives its one exemption text. */
export const taxValues = (
  row: ComputedRow,
  currency: ComputedInvoice['currency'],
  textOf: (text: ComputedRow['exemptionText']) => string | null,
): Record<string, FieldValue | null> => ({
  tax_code: row.taxCode,
  category: row.category,
  rate: Number(row.rate),
  taxable: { amount: row.taxable, currency },
  tax: { amount: row.tax, currency },
  exemption_code: row.exemptionCode,
  exemption_text: textOf(row.exemptionText),
});

/** The tax row of a draft. A posting adds the base amounts. */
export function taxRow(
  tax: RecordTypeDef,
  row: ComputedRow,
  currency: ComputedInvoice['currency'],
  textOf: (text: ComputedRow['exemptionText']) => string | null,
): { key: string; values: Record<string, FieldValue | null> } {
  return { key: taxRowKey(row), values: valuesByField(tax, taxValues(row, currency, textOf)) };
}

/**
 * The issues of values (by column) that the fields of the type do not take, each at its column. A
 * tenant may map a column with a field of another type (an address of one line, an email address):
 * the system write would then end the whole change without a word a person can use. It judges a value
 * as that write does: any option of a choice will do.
 */
export function unfit(
  type: RecordTypeDef,
  values: Readonly<Record<string, FieldValue | null>>,
): ComputedInvoice['issues'] {
  const ids = columns(type);
  return Object.entries(values).flatMap(([column, value]) => {
    const field = type.fields.find((f) => f.id === ids[column]);
    if (field === undefined) return [];
    const chosen = field.type === 'choice' && typeof value === 'string';
    const result = normalizeValue(chosen ? { ...field, options: [{ id: value }] } : field, value);
    return result.ok ? [] : [{ path: column, code: result.code }];
  });
}

/** The most digits after the point an exchange rate is stored with. */
export const EXCHANGE_DIGITS = 12;

/**
 * An exchange rate as it will be read back: the field on `exchange_rate` holds a number, so a rate of
 * many digits comes back changed. Everything is computed with this one. Null for what is no rate, or
 * is none any more.
 */
export function storedRate(rate: string): string | null {
  if (!isRate(rate)) return null;
  const stored = toDecimalString(Number(rate), EXCHANGE_DIGITS);
  return isRate(stored) ? normalizeRate(stored) : null;
}

/** The amounts of a document in the company's currency, by line id and by `taxRowKey`. */
export interface Bases {
  lines: ReadonlyMap<string, number>;
  rows: ReadonlyMap<string, { taxable: number; tax: number }>;
  netTotal: number;
  taxTotal: number;
  total: number;
}

/**
 * The base amounts of a computed document without issues (design part 15, D14); null when one is
 * too large to be stored.
 */
export function basesOf(
  { currency, lines, breakdown }: ComputedInvoice,
  { base, exchangeRate }: { base: string; exchangeRate: string },
): Bases | null {
  const amountLines = lines.map(({ id, net, category, rate }) => {
    if (net === null || category === null || rate === null) {
      throw new Error('base amounts of a document with an issue');
    }
    return { lineId: id, net, category, rate };
  });
  let amounts: BaseAmounts;
  try {
    amounts = baseAmounts({
      lines: amountLines,
      rows: breakdown,
      from: currency,
      to: base,
      exchangeRate,
    });
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  return {
    lines: new Map(amounts.lines.map((line) => [line.lineId, line.netBase])),
    rows: new Map(
      amounts.rows.map((r) => [taxRowKey(r), { taxable: r.taxableBase, tax: r.taxBase }]),
    ),
    netTotal: amounts.netTotalBase,
    taxTotal: amounts.taxTotalBase,
    total: amounts.totalBase,
  };
}
