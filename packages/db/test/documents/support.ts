// Shared by the tests of the document guards (track T15D, docs/design/part-15.md 3.2): what a
// statement answers, the setting of the system's own writes, and the rows most cases start from.
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { insertSql } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

export const OK = 'ok';

/** What a refused statement answers: the code of a guard (P0001), else the SQLSTATE. */
export function codeOf(e: unknown): string {
  const { code, message } = e as { code?: unknown; message?: unknown };
  return String(code === 'P0001' ? message : (code ?? e));
}

/** Runs a statement in a savepoint of the open transaction: `ok`, or what refused it. */
export async function outcome(
  c: SqlRunner,
  text: string,
  params: readonly unknown[] = [],
): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return OK;
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return codeOf(e);
  }
}

/** Runs a statement that must pass; one that touched no row is an error of the test. */
export async function must(
  c: SqlRunner,
  text: string,
  params: readonly unknown[] = [],
): Promise<void> {
  const rows = await c.query(`${text} returning 1 as done`, params);
  if (rows.length === 0) throw new Error(`no row was touched: ${text}`);
}

/** The setting of the system's own writes, for the rest of the transaction. */
export async function documentWrite(c: SqlRunner, on: boolean): Promise<void> {
  await c.query(`select set_config('erp.document_write', $1, true)`, [on ? 'on' : 'off']);
}

export async function setTenant(c: SqlRunner, tenantId: string): Promise<void> {
  await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
}

/** Inserts a row of schema `tenant` that must pass. */
export async function put(c: SqlRunner, table: string, row: JsonObject): Promise<void> {
  const { text, params } = insertSql(table, row);
  await c.query(text, params);
}

/** What inserting the row answers. */
export function putOutcome(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  return outcome(c, text, params);
}

/** A new legal entity of the tenant; answers its id. */
export async function newEntity(c: SqlRunner, tenantId: string): Promise<string> {
  const row = tenantRows.legal_entities?.(tenantId).row as JsonObject;
  await put(c, 'legal_entities', row);
  return String(row.id);
}

/** Closes a period of an entity up to and including `through`. */
export function lockPeriod(
  c: SqlRunner,
  tenantId: string,
  entityId: string,
  through: string,
  area = 'sales',
): Promise<void> {
  return put(c, 'period_locks', {
    tenant_id: tenantId,
    legal_entity_id: entityId,
    area,
    locked_through: through,
  });
}

/** A column of a table of schema `tenant`, as the catalog has it. */
export interface Column {
  name: string;
  /** Without a length or a scale: `numeric`, `timestamp with time zone`. */
  type: string;
}

/** The columns of a table in their order, read from the catalog: one added later is in it too. */
export function columnsOf(c: SqlRunner, table: string): Promise<Column[]> {
  return c.query<{ name: string; type: string }>(
    `select a.attname::text as name, format_type(a.atttypid, null) as type
       from pg_attribute a
      where a.attrelid = to_regclass('tenant.' || $1::text) and a.attnum > 0 and not a.attisdropped
      order by a.attnum`,
    [table],
  );
}

/**
 * The arguments of the one document guard of a table, `document_guard` or `document_line_guard`; a
 * table may have other triggers beside it.
 */
export async function guardArgs(c: SqlRunner, table: string): Promise<string[]> {
  const rows = await c.query<{ args: string[] }>(
    `select string_to_array(encode(t.tgargs, 'escape'), '\\000') as args
       from pg_trigger t join pg_proc p on p.oid = t.tgfoid
      where t.tgrelid = to_regclass('tenant.' || $1::text) and not t.tgisinternal
        and p.proname in ('document_guard', 'document_line_guard')`,
    [table],
  );
  if (rows.length !== 1) throw new Error(`tenant.${table} has ${rows.length} guards, not one`);
  // Every argument ends with the separator, so the last element is empty.
  return (rows[0]?.args ?? []).slice(0, -1);
}

/** SQL for a value of the column other than the one it has; the guards run before the checks. */
export function otherValue({ name, type }: Column): string {
  const now: Record<string, string> = {
    uuid: `'${newId()}'`,
    text: `coalesce("${name}", '') || 'X'`,
    integer: `coalesce("${name}", 0) + 1`,
    bigint: `coalesce("${name}", 0) + 1`,
    numeric: `coalesce("${name}", 0) + 1`,
    date: `coalesce("${name}", '2026-01-01') + 1`,
    'timestamp with time zone': `coalesce("${name}", now()) + interval '1 day'`,
    boolean: `not coalesce("${name}", false)`,
    jsonb: `'{"attacked": true}'`,
  };
  const value = now[type];
  if (!value) throw new Error(`no other value for ${name} of type ${type}: add one here`);
  return value;
}

/** Columns that take only some values: one of them, never the default. */
const CHOSEN: Record<string, string> = {
  kind: 'credit_note',
  status: 'posted',
  payment_state: 'partial',
  render_state: 'done',
  delivery_state: 'sent',
  unit: 'HUR',
  supply: 'goods',
  service_place: 'customer',
};

/** A value the column takes, as JSON; never its default. */
export function sampleValue({ name, type }: Column): JsonObject[string] {
  if (name in CHOSEN) return CHOSEN[name] as string;
  if (/(^|_)currency$/.test(name)) return 'SEK';
  const by: Record<string, JsonObject[string]> = {
    uuid: newId(),
    text: `${name} as written`,
    integer: 2,
    bigint: 12_345,
    numeric: '12.50',
    date: DAY,
    'timestamp with time zone': `${DAY}T10:00:00.123456Z`,
    boolean: true,
    jsonb: { a: 1 },
  };
  const value = by[type];
  if (value === undefined) throw new Error(`no value for ${name} of type ${type}: add one here`);
  return value;
}

/** The date of the invoices below. */
export const DAY = '2026-03-15';

/** A row of the table with a value in every column but those of `without`, `over` on top. */
export async function fullRow(
  c: SqlRunner,
  table: string,
  tenantId: string,
  over: JsonObject = {},
  without: readonly string[] = ['deleted_at'],
): Promise<JsonObject> {
  const row: JsonObject = {};
  for (const column of await columnsOf(c, table)) {
    if (!without.includes(column.name)) row[column.name] = sampleValue(column);
  }
  return { ...row, tenant_id: tenantId, id: newId(), ...over };
}

/** A draft invoice of the entity that a user could have written; answers its id. */
export async function draftInvoice(
  c: SqlRunner,
  tenantId: string,
  entityId: string,
  over: JsonObject = {},
): Promise<string> {
  const row: JsonObject = {
    ...(tenantRows.rt_invoice?.(tenantId).row as JsonObject),
    legal_entity_id: entityId,
    issue_date: DAY,
    ...over,
  };
  await put(c, 'rt_invoice', row);
  return String(row.id);
}

/** What posting the draft as the system does answers; it leaves the setting off. */
export async function postOutcome(
  c: SqlRunner,
  id: string,
  number = `F-${newId()}`,
): Promise<string> {
  await documentWrite(c, true);
  const got = await outcome(
    c,
    `update tenant.rt_invoice set status = 'posted', number = $2, posted_at = now()
      where id = $1::uuid`,
    [id, number],
  );
  await documentWrite(c, false);
  return got;
}

export interface InvoiceIds {
  invoice: string;
  line: string;
  tax: string;
}

/**
 * An invoice with a line and a tax row, a value in every column, posted (and reversed) by the
 * steps of the system. It leaves the setting off.
 */
export async function closedInvoice(
  c: SqlRunner,
  tenantId: string,
  entityId: string,
  state: 'posted' | 'reversed' = 'posted',
): Promise<InvoiceIds> {
  await documentWrite(c, true);
  const invoice = await fullRow(c, 'rt_invoice', tenantId, {
    legal_entity_id: entityId,
    status: 'draft',
    number: `F-${newId()}`,
  });
  await put(c, 'rt_invoice', invoice);
  const own = { invoice_id: invoice.id as string };
  const line = await fullRow(c, 'rt_invoice_line', tenantId, own);
  await put(c, 'rt_invoice_line', line);
  const tax = await fullRow(c, 'rt_invoice_tax', tenantId, own);
  await put(c, 'rt_invoice_tax', tax);
  for (const status of state === 'posted' ? ['posted'] : ['posted', 'reversed']) {
    await must(c, 'update tenant.rt_invoice set status = $2 where id = $1::uuid', [
      invoice.id,
      status,
    ]);
  }
  await documentWrite(c, false);
  return { invoice: String(invoice.id), line: String(line.id), tax: String(tax.id) };
}
