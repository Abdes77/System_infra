// The rows of an invoice as this track reads and writes them (design part 15, 4.6): the document
// with its lines in one read transaction, and the values of its tax rows. The job, the posting and
// credits write tax rows through here only, so one key names a row everywhere. Server only; who
// may read is the policy that is passed.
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
import { type ComputedInvoice, type ComputedRow, type InvoiceRow, MAX_LINES } from './compute.ts';
import { columns, type InvoicingTypes } from './context.ts';
import { cellsOf, customerFields } from './load.ts';
import type { ComputedProviderInvoice, ComputedProviderRow } from './tax-provider-engine.ts';
import { type ProviderRow, sumOf } from './us-tax/amounts.ts';
import type { UsTaxCategory, UsTaxCode } from './us-tax/answer.ts';
import type { CreditNoteInput } from './us-tax/credit-note.ts';
import { jurisdictionKeys, keyOnLine, type StoredTaxRow } from './us-tax/keys.ts';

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
 * null when `policy` shows none.
 */
export async function readDocument<T = undefined>(
  db: TenantDb,
  types: InvoicingTypes,
  as: ReadAs,
  id: string,
  beside?: (tx: TenantReadTx, header: RecordRow) => Promise<T>,
): Promise<(InvoiceDocument & { beside: T | undefined }) | null> {
  return db.read(async (tx) => {
    const store = storeOn(tx, as);
    const [header] = await store.getMany(types.invoice.id, [id]);
    if (header === undefined) return null;
    const lines = await rowsOf(store, types.line, header.id);
    return { header, lines, beside: await beside?.(tx, header) };
  });
}

/** What a posting reads of a customer: for every engine, and what the engine `provider` adds. */
export interface CustomerReading {
  every: (FieldValue | null)[];
  provider: (FieldValue | null)[];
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
): Promise<CustomerReading | null> {
  const id = cellsOf(types.invoice, header).text('customer_id');
  if (types.customer === null || id === null) return null;
  const [row] = await storeOn(tx, as).getMany(types.customer.id, [id]);
  if (row === undefined) return null;
  const { every, provider } = customerFields(types.customer);
  const read = (fields: string[]) => fields.map((field) => row.values[field] ?? null);
  return { every: read(every), provider: read(provider) };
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

/**
 * What names a tax row of an invoice: one row per category and rate, but one per line and
 * jurisdiction where a tax provider computed it, whose rows bring their key.
 */
export const taxRowKey = (row: { category: string; rate: string; key?: string }): string =>
  row.key ?? `${row.category}:${row.rate}`;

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

/** What the key of a stored row of a tax provider is made of. */
const jurisdictionOf = (tax: RecordTypeDef, row: RecordRow): StoredTaxRow => {
  const cells = cellsOf(tax, row);
  return {
    id: row.id,
    lineId: cells.text('line_id') ?? '',
    level: cells.text('jurisdiction_level'),
    region: cells.text('jurisdiction_region'),
    code: cells.text('jurisdiction_code'),
    name: cells.text('jurisdiction_name'),
  };
};

/**
 * The same for the rows of a tax provider, `stored` being all rows the document has. Which of two
 * districts of one name on one line a row is, only the others tell; so a row that is written later
 * is read beside those of its line. Written in the order of `twinsInKeyOrder`, each row gives back
 * the key it came with. A row of another engine has a key no new row has.
 */
export function storedProviderRowKey(
  tax: RecordTypeDef,
  stored: readonly RecordRow[],
): (row: RecordRow) => string {
  const read = (row: RecordRow) => jurisdictionOf(tax, row);
  const byLine = new Map<string, StoredTaxRow[]>();
  const keys = new Map<string, string>();
  const add = (row: RecordRow): void => {
    const one = read(row);
    const line = byLine.get(one.lineId) ?? [];
    line.push(one);
    byLine.set(one.lineId, line);
  };
  for (const row of stored) add(row);
  for (const line of byLine.values()) {
    for (const [id, key] of jurisdictionKeys(line)) keys.set(id, key);
  }
  return (row) => {
    let key = keys.get(row.id);
    if (key === undefined) {
      add(row);
      key = jurisdictionKeys(byLine.get(read(row).lineId) ?? []).get(row.id) as string;
      keys.set(row.id, key);
    }
    return key;
  };
}

/**
 * What a tax row says beside its base amounts, by column; `textOf` gives its one exemption text. Only
 * a row of a tax provider names the columns of migration 1540: a tenant on the template before it has
 * no field on them.
 */
export const taxValues = (
  row: ComputedRow | ComputedProviderRow,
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
  ...('lineId' in row
    ? {
        line_id: row.lineId,
        jurisdiction_level: row.level,
        jurisdiction_region: row.region,
        jurisdiction_name: row.name,
        jurisdiction_code: row.code,
        taxability_reason: row.reason,
      }
    : {}),
});

/** The tax row of a draft. A posting adds the base amounts. */
export function taxRow(
  tax: RecordTypeDef,
  row: ComputedRow | ComputedProviderRow,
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

/** The exchange rate the document `header` was posted with, as its credit notes keep it. */
export function postedRate(invoice: RecordTypeDef, header: RecordRow): string {
  const stored = cellsOf(invoice, header).number('exchange_rate');
  const written = stored === null ? null : toDecimalString(stored, EXCHANGE_DIGITS);
  const rate = written === null ? null : storedRate(written);
  if (rate === null) throw new Error('a posted invoice has no exchange rate');
  return rate;
}

// ---------- what a credit note takes back of a provider's tax ----------

const US_TAX_CODES: ReadonlySet<string | null> = new Set<UsTaxCode>(['US_ST', 'US_EX', 'US_NT']);

/**
 * Whether the tax of a posted invoice came from a tax provider: by what is stored of it, never by the
 * company as it is today. Every line and every tax row of such an invoice has a code of `./us-tax`.
 */
export const taxedByUsRules = (
  { invoice, line }: Pick<InvoicingTypes, 'invoice' | 'line'>,
  header: RecordRow,
  lines: readonly RecordRow[],
): boolean =>
  cellsOf(invoice, header).text('tax_calculation_ref') !== null ||
  lines.some((row) => US_TAX_CODES.has(cellsOf(line, row).text('posted_tax_code')));

/** A tax row as stored: beside its amounts the words about the tax, which a credit repeats. */
export type StoredProviderRow = ProviderRow & Pick<InvoiceRow, 'exemptionCode' | 'exemptionText'>;

/** All `creditProviderInvoice` needs but the parts of the credit note itself. */
export type ProviderCredit = Omit<CreditNoteInput, 'parts'>;

/**
 * What an invoice with a provider's tax was posted with, and what its posted credit notes took back,
 * by the invoice's own line ids and row keys. Only stored figures; `taxes` holds the rows of all of
 * them. A row that lacks a figure of a posted document is a fault, not a refusal.
 */
export function providerCreditOf(
  { invoice, line, tax }: Pick<InvoicingTypes, 'invoice' | 'line' | 'tax'>,
  header: RecordRow,
  lines: readonly RecordRow[],
  noteLines: readonly RecordRow[],
  taxes: readonly RecordRow[],
): ProviderCredit {
  const given = <T>(value: T | null | undefined, what: string): T => {
    if (value === null || value === undefined) throw new Error(`a posted document has no ${what}`);
    return value;
  };
  const amount = (cells: ReturnType<typeof cellsOf>, column: string): number =>
    given(cells.money(column), column).amount;
  const keys = jurisdictionKeys(taxes.map((row) => jurisdictionOf(tax, row)));
  const rowsByLine = new Map<string, StoredProviderRow[]>();
  for (const row of taxes) {
    const cells = cellsOf(tax, row);
    const lineId = given(cells.text('line_id'), 'line_id');
    const read: StoredProviderRow = {
      key: keys.get(row.id) as string,
      lineId,
      taxCode: given(cells.text('tax_code'), 'tax_code') as UsTaxCode,
      category: given(cells.text('category'), 'category') as UsTaxCategory,
      rate: given(rateText(cells.number('rate')), 'rate'),
      taxable: amount(cells, 'taxable'),
      tax: amount(cells, 'tax'),
      taxableBase: amount(cells, 'taxable_base'),
      taxBase: amount(cells, 'tax_base'),
      level: cells.text('jurisdiction_level') as ProviderRow['level'],
      region: cells.text('jurisdiction_region'),
      name: cells.text('jurisdiction_name'),
      code: cells.text('jurisdiction_code'),
      reason: cells.text('taxability_reason'),
      exemptionCode: cells.text('exemption_code'),
      exemptionText: cells.text('exemption_text'),
    };
    rowsByLine.set(lineId, [...(rowsByLine.get(lineId) ?? []), read]);
  }
  const rowsOfLine = (id: string) => rowsByLine.get(id) ?? [];
  /** The tax of a line is stored in its rows only. */
  const amountsOf = (row: RecordRow, cells: ReturnType<typeof cellsOf>) => ({
    net: amount(cells, 'net_amount'),
    netBase: amount(cells, 'net_base'),
    tax: sumOf(rowsOfLine(row.id).map((r) => r.tax)),
  });
  const cells = cellsOf(invoice, header);
  return {
    invoice: {
      lines: lines.map((row) => {
        const at = cellsOf(line, row);
        return {
          lineId: row.id,
          ...amountsOf(row, at),
          taxCode: given(at.text('posted_tax_code'), 'posted_tax_code') as UsTaxCode,
          category: given(at.text('tax_category'), 'tax_category') as UsTaxCategory,
          rate: given(rateText(at.number('tax_rate')), 'tax_rate'),
        };
      }),
      rows: lines.flatMap((row) => rowsOfLine(row.id)),
    },
    credited: {
      lines: noteLines.map((row) => {
        const at = cellsOf(line, row);
        return {
          lineId: given(at.text('credits_line_id'), 'credits_line_id'),
          ...amountsOf(row, at),
        };
      }),
      rows: noteLines.flatMap((row) => {
        const credits = given(cellsOf(line, row).text('credits_line_id'), 'credits_line_id');
        return rowsOfLine(row.id).map(({ key, taxable, tax: of, taxableBase, taxBase }) => ({
          key: keyOnLine(key, row.id, credits),
          taxable,
          tax: of,
          taxableBase,
          taxBase,
        }));
      }),
    },
    from: given(cells.money('total'), 'total').currency,
    to: given(cells.money('total_base'), 'total_base').currency,
    exchangeRate: postedRate(invoice, header),
  };
}

/** The amounts of a document in the company's currency, by line id and by `taxRowKey`. */
export interface Bases {
  lines: ReadonlyMap<string, number>;
  rows: ReadonlyMap<string, { taxable: number; tax: number }>;
  netTotal: number;
  taxTotal: number;
  total: number;
}

/** The base amounts a provider's invoice brings: each row and line was converted by itself. */
function providedBases({ base, lines, breakdown }: ComputedProviderInvoice): Bases {
  if (base === null) throw new Error('a provider document without its base amounts');
  const known = (amount: number | null | undefined): number => {
    if (amount === null || amount === undefined) throw new Error('a base amount is missing');
    return amount;
  };
  return {
    lines: new Map(lines.map(({ id, netBase }) => [id, known(netBase)])),
    rows: new Map(
      breakdown.map((row) => [
        taxRowKey(row),
        { taxable: known(row.taxableBase), tax: known(row.taxBase) },
      ]),
    ),
    netTotal: base.net,
    taxTotal: base.tax,
    total: base.total,
  };
}

/**
 * The base amounts of a computed document without issues (design part 15, D14); null when one is
 * too large to be stored. Those of a provider's invoice are there already.
 */
export function basesOf(
  computed: ComputedInvoice | ComputedProviderInvoice,
  { base, exchangeRate }: { base: string; exchangeRate: string },
): Bases | null {
  if ('taxPending' in computed) return providedBases(computed);
  const { currency, lines, breakdown } = computed;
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
