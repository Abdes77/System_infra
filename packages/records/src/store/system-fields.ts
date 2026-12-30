// What a write through the store may not do on the typed tables of documents (docs/design/part-15.md
// D4, D5; docs/design/part-18.md 4.2; records.md §6.8 to §6.10): set a system column, write a row only the system makes, change
// a document that is not a draft or a line of one. The guard triggers of the database (migration
// 1510) hold the same rules whatever the application does; `databaseRefusal` turns what they, the
// guards of the ledger (1802) and the checks and unique indexes of the tables refuse into the
// store's own answers.
//
// Fields are found by their column, never by a template's field id or key: a tenant may map a
// column with a field of its own. A type on none of these tables sends no statement here.
import {
  ForbiddenError,
  InvalidChangeError,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import type { CreateInput, FieldDef, RecordTypeDef, Values, ValuesPatch } from '../contract.ts';
import {
  columnDefOf,
  documentTypeOf,
  fieldOfColumn,
  isSystemField,
  typedTableOf,
} from '../model/typed-tables.ts';
import { normalizeValue, validateValues } from '../model/values.ts';
import { visibleValues } from './access.ts';
import type { DocumentStatus } from './document-state.ts';
import { readAccessOrNull, type StoreContext, tableOf } from './get.ts';
import { sameValue } from './merge.ts';

const isPlain = (values: unknown): values is Record<string, unknown> =>
  values !== null && typeof values === 'object' && !Array.isArray(values);

/**
 * `values` without the keys of the system fields of `type`, for every caller: like a sent computed
 * value, a sent system value is left out, not refused. Input that is no plain object is passed on
 * for validation to refuse.
 */
export function dropSystem<T>(type: RecordTypeDef, values: T): T {
  if (typedTableOf(type) === null || !isPlain(values)) return values;
  const system = new Set(type.fields.filter((f) => isSystemField(type, f)).map((f) => f.id));
  if (system.size === 0) return values;
  return Object.fromEntries(Object.entries(values).filter(([id]) => !system.has(id))) as T;
}

/**
 * `type` without its system fields, as the steps that require or fill values of a create see it:
 * no system field is required of the caller, and no default company, org unit or number is given
 * to one. The same object when the type has none.
 */
export function withoutSystemFields(type: RecordTypeDef): RecordTypeDef {
  if (typedTableOf(type) === null) return type;
  const fields = type.fields.filter((f) => !isSystemField(type, f));
  return fields.length === type.fields.length ? type : { ...type, fields };
}

/**
 * The values the server gives the system fields of a new record (`RecordStoreDeps.systemValues`,
 * records.md §6.8), in stored form. The hook may name system fields of `type` alone; a column that
 * must have a value and got none, without a hook too, is the refusal the registry names for it.
 */
export async function serverValues(
  ctx: StoreContext,
  tx: TenantReadTx,
  type: RecordTypeDef,
  input: CreateInput,
): Promise<ValuesPatch> {
  const given = (await ctx.systemValues?.(tx, type, input)) ?? {};
  const fields = type.fields.filter((f) => isSystemField(type, f) && Object.hasOwn(given, f.id));
  if (fields.length !== Object.keys(given).length) {
    throw new InvalidChangeError(`systemValues gave ${type.key} more than its system fields`);
  }
  const { values, issues } = validateValues({ ...type, fields }, given, 'create');
  if (issues.length > 0) throw forCaller(ctx, type, new ValidationError(issues));
  const missing = Object.entries(typedTableOf(type)?.columns ?? {}).flatMap(([name, column]) => {
    const field = column.missing && fieldOfColumn(type, name);
    return column.missing && !(field && Object.hasOwn(values, field.id)) ? [column.missing] : [];
  });
  if (missing.length > 0) throw new ValidationError(missing.map((issue) => ({ ...issue })));
  return values;
}

/** `ForbiddenError` for a type whose rows only the system makes, whoever writes. */
export function refuseSystemRows(type: RecordTypeDef): void {
  if (typedTableOf(type)?.rows === 'system') throw new ForbiddenError();
}

/** The path a `document_posted` refusal names: the first field the caller sent, else `id`. */
export function firstSent(values: unknown): string {
  return (isPlain(values) ? Object.keys(values)[0] : undefined) ?? 'id';
}

/** `document_posted` at `path` unless `status` is `draft`. */
export function refusePosted(status: DocumentStatus | undefined, path: string): void {
  if (status !== 'draft') throw new ValidationError([{ path, code: 'document_posted' }]);
}

/** The field that names the document of a line; null on a type that is on no line table. */
function parentFieldOf(type: RecordTypeDef): FieldDef | null {
  const parent = typedTableOf(type)?.parent;
  return parent ? fieldOfColumn(type, parent.column) : null;
}

/**
 * The document `values` put a line of `type` into: its id, null when they clear it, undefined when
 * they do not name one, or name it in a form validation refuses.
 */
export function parentIn(type: RecordTypeDef, values: unknown): string | null | undefined {
  const field = parentFieldOf(type);
  if (field === null || !isPlain(values) || !Object.hasOwn(values, field.id)) return undefined;
  const sent = normalizeValue(field, values[field.id]);
  return sent.ok ? (sent.value as string | null) : undefined;
}

/**
 * `refusal` as the caller may see it: an issue at a field their policy hides has the path `''`, as
 * a rule's has (records.md §6.8). A sent value of such a field is dropped, so the
 * refused one is never the caller's own.
 */
export function forCaller(
  ctx: StoreContext,
  type: RecordTypeDef,
  refusal: ValidationError,
): ValidationError {
  const visible = visibleValues(ctx, type);
  return new ValidationError(
    refusal.issues.map((issue) =>
      Object.hasOwn(visible({ [issue.path]: '' }), issue.path) ? issue : { ...issue, path: '' },
    ),
  );
}

/** `document_parent` at the parent field of a line, or at `''` when the caller may not see it. */
function parentRefusal(ctx: StoreContext, type: RecordTypeDef): ValidationError {
  const path = parentFieldOf(type)?.id ?? '';
  return forCaller(ctx, type, new ValidationError([{ path, code: 'document_parent' }]));
}

/**
 * Refuses the write of a line of `type` unless each of `parents`, the documents it belongs or
 * belonged to, is a draft the caller may read. No document, a deleted or foreign one and one the
 * caller may not read are the same `document_parent`, judged before the state, so a line never
 * tells the state of a document its writer cannot see; then `document_posted` at `path`. Asked
 * after the documents were locked (`lockWithParents`, `lockParents`). A type on no line table is
 * not asked.
 */
export async function checkParents(
  ctx: StoreContext,
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  type: RecordTypeDef,
  parents: readonly (string | null | undefined)[],
  path: string,
): Promise<void> {
  const table = typedTableOf(type)?.parent?.table;
  if (table === undefined) return;
  const target = documentTypeOf(ctx.schema, table);
  const read = target === null ? null : readAccessOrNull(ctx, target);
  const ids = [...new Set(parents)].filter((id) => typeof id === 'string');
  if (target === null || read === null || ids.length !== new Set(parents).size) {
    throw parentRefusal(ctx, type);
  }
  const params: unknown[] = [tx.tenantId, target.id, ids];
  const where = [
    'r.tenant_id = $1::uuid',
    'r.type_id = $2::uuid',
    'r.id = any($3::uuid[])',
    'r.deleted_at is null',
    ...read.conditions(params),
  ];
  const rows = await tx.query<{ status: DocumentStatus }>(
    `select r.status from ${tableOf(target)} r where ${where.join(' and ')}`,
    params,
  );
  if (rows.length !== ids.length) throw parentRefusal(ctx, type);
  for (const row of rows) refusePosted(row.status, path);
}

/** A document or line table: its guards leave columns to the table. */
const guarded = (type: RecordTypeDef): boolean => {
  const table = typedTableOf(type);
  return table?.document !== undefined || table?.parent !== undefined;
};

/**
 * True for a type whose table fills columns itself: a document or a line table, and one whose
 * registry entry names a default (an account is active when the save does not say).
 */
export function hasTableDefaults(type: RecordTypeDef): boolean {
  const columns = Object.values(typedTableOf(type)?.columns ?? {});
  return guarded(type) || columns.some((column) => column.default !== undefined);
}

/**
 * The values the columns of a table take when an insert names none (a draft's `status`), by field id
 * and in stored form: what the formulas and rules of a create must see of the row as it is inserted.
 * Of a document or line table read from the catalog, as the guards of 1510 do; of any other the
 * registry names them all, and no statement is sent.
 */
export async function tableDefaults(tx: TenantWriteTx, type: RecordTypeDef): Promise<Values> {
  if (!guarded(type)) {
    const named: Values = {};
    for (const field of type.fields) {
      const value = normalizeValue(field, columnDefOf(type, field)?.default ?? null);
      if (value.ok && value.value !== null) named[field.id] = value.value;
    }
    return named;
  }
  const columns = Object.keys(typedTableOf(type)?.columns ?? {});
  const found = await tx.query<{ name: string; value: string }>(
    `select quote_ident(a.attname) as name, pg_get_expr(d.adbin, d.adrelid) as value
       from pg_attribute a join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
      where a.attrelid = $1::regclass and a.attgenerated = '' and a.attname::text = any($2::text[])`,
    [tableOf(type), columns],
  );
  if (found.length === 0) return {};
  // The expressions are the table's own, written by a migration.
  const [row] = await tx.query<{ row: Record<string, unknown> }>(
    `select to_jsonb(d) as row from (select ${found.map((f) => `${f.value} as ${f.name}`).join(', ')}) d`,
  );
  const out: Values = {};
  for (const [column, input] of Object.entries(row?.row ?? {})) {
    const field = fieldOfColumn(type, column);
    const value = field && normalizeValue(field, input);
    if (field && value?.ok && value.value !== null) out[field.id] = value.value;
  }
  return out;
}

/**
 * Switches the setting of the system's own writes, which lets a system column of a draft change (the
 * guards of migration 1510). On directly before the writing statement, off directly after it; a
 * transaction that failed between the two is rolled back and the setting with it.
 */
export async function systemWriteSetting(tx: TenantWriteTx, on: boolean): Promise<void> {
  await tx.query(`select set_config('erp.document_write', $1, true)`, [on ? 'on' : 'off']);
}

/**
 * What the guard triggers of the migrations 1510 and 1802 raise, as SQLSTATE P0001 and the whole
 * message. `ACCOUNT_IN_USE` is not here: its path is the field that changed (`inUseIssues`).
 */
const GUARD_CODES: ReadonlyMap<string, string> = new Map([
  ['DOCUMENT_POSTED', 'document_posted'],
  ['PERIOD_LOCKED', 'period_locked'],
  ['DOCUMENT_SYSTEM_COLUMN', 'system_column'],
  ['DOCUMENT_PARENT', 'document_parent'],
  ['LEDGER_UNBALANCED', 'entry_unbalanced'],
  ['LEDGER_LINE', 'entry_line'],
  ['LEDGER_ACCOUNT', 'entry_account'],
  ['LEDGER_ACCOUNT_PACK', 'account_other_pack'],
]);
/** The checks over two columns a person fills, with the column and the code of their issue. */
const PAIR_CHECKS: ReadonlyMap<string, { column: string; code: string }> = new Map([
  ['rt_ledger_account_kind_report_line', { column: 'report_line', code: 'kind_report_line' }],
]);
/** The primary keys of `json` records: PostgreSQL names the index of the part, never the parent's. */
const JSON_KEYS = /^(records|records_v2_p\d{2})_pkey$/;

interface Issue {
  path: string;
  code: string;
}

/** An update of a row: its stored values and the patch, both by field id. */
export interface RefusedUpdate {
  before: Values;
  patch: ValuesPatch;
}

/** The field a person fills on `column` of the type's table; null for a system column or none. */
function openField(type: RecordTypeDef, column: string): FieldDef | null {
  const table = typedTableOf(type);
  const field =
    table !== null && Object.hasOwn(table.columns, column) ? fieldOfColumn(type, column) : null;
  return field === null || isSystemField(type, field) ? null : field;
}

/** `openField` of the column a constraint named `<table>_<column><end>` is on. */
function constrainedField(type: RecordTypeDef, constraint: string, end: string): FieldDef | null {
  const start = `${type.table}_`;
  if (!constraint.startsWith(start) || !constraint.endsWith(end)) return null;
  return openField(type, constraint.slice(start.length, -end.length));
}

/** The issue of a value that the check `constraint` of the type's table refused; null for a fault. */
function checkIssue(type: RecordTypeDef, constraint: string): Issue | null {
  const pair = PAIR_CHECKS.get(constraint);
  if (pair !== undefined && constraint.startsWith(`${type.table}_`)) {
    const field = openField(type, pair.column);
    return field && { path: field.id, code: pair.code };
  }
  const field = constrainedField(type, constraint, '_check');
  return (
    field && { path: field.id, code: field.type === 'choice' ? 'unknown_option' : 'invalid_format' }
  );
}

/** The issue of the unique refusal by `constraint`; null for every index not named here. */
function uniqueIssue(type: RecordTypeDef, constraint: string): Issue | null {
  const key =
    type.storage === 'json' ? JSON_KEYS.test(constraint) : `${type.table}_pkey` === constraint;
  if (key) return { path: 'id', code: 'id_taken' };
  const table = typedTableOf(type);
  if (table?.document && constraint === `${table.table}_number_key`) {
    const number = fieldOfColumn(type, 'number');
    return number && { path: number.id, code: 'number_taken' };
  }
  const field = constrainedField(type, constraint, '_key');
  return field && { path: field.id, code: 'not_unique' };
}

/** The issue of a null in a column that takes none; null for a system column and another table. */
function nullIssue(type: RecordTypeDef, table: unknown, column: unknown): Issue | null {
  if (table !== type.table || typeof column !== 'string') return null;
  const field = openField(type, column);
  return field && { path: field.id, code: 'required' };
}

/**
 * `account_in_use` at each field the update changed that `ledger_account_guard` (1802) holds: the
 * number, the kind and the statement of the report line (`bs` or `pl`, its first three
 * characters); at `id` for a removal, or when the caller tells of no update.
 */
function inUseIssues(type: RecordTypeDef, update: RefusedUpdate | undefined): Issue[] {
  const statement = (value: unknown) => (typeof value === 'string' ? value.slice(0, 3) : value);
  const changed = ['number', 'kind', 'report_line'].flatMap((column) => {
    const field = fieldOfColumn(type, column);
    if (!update || !field || !Object.hasOwn(update.patch, field.id)) return [];
    const [was, now] = [update.before[field.id] ?? null, update.patch[field.id] ?? null];
    const same = column === 'report_line' ? statement(was) === statement(now) : sameValue(was, now);
    return same ? [] : [field.id];
  });
  return (changed.length > 0 ? changed : ['id']).map((path) => ({ path, code: 'account_in_use' }));
}

/**
 * The store's answer to a refusal of the database on a write of a row of `type`, or null when the
 * error is none of them (a fault of the code, or another table's): the caller then throws the error
 * on as it is. The guards' codes at the path `id`, `account_in_use` at the fields `update` changed;
 * the primary key `id_taken`; the number index of a document table `number_taken`, a unique index on
 * any other column a person fills `not_unique`; a value a check on one column refuses
 * `unknown_option` or `invalid_format` at its field, a null in a column that takes none `required`
 * (records.md §6.8). It knows no caller: `forCaller` hides the path of a field the caller may not
 * see.
 */
export function databaseRefusal(
  type: RecordTypeDef,
  error: unknown,
  update?: RefusedUpdate,
): ValidationError | null {
  if (error === null || typeof error !== 'object') return null;
  const e = error as Record<
    'code' | 'message' | 'constraint_name' | 'table_name' | 'column_name',
    unknown
  >;
  const constraint = typeof e.constraint_name === 'string' ? e.constraint_name : '';
  let issue: Issue | null = null;
  if (e.code === 'P0001') {
    if (e.message === 'ACCOUNT_IN_USE') return new ValidationError(inUseIssues(type, update));
    const code = GUARD_CODES.get(String(e.message));
    issue = code === undefined ? null : { path: 'id', code };
  } else if (e.code === '23505') {
    issue = uniqueIssue(type, constraint);
  } else if (e.code === '23514') {
    issue = checkIssue(type, constraint);
  } else if (e.code === '23502') {
    issue = nullIssue(type, e.table_name, e.column_name);
  }
  return issue && new ValidationError([issue]);
}
