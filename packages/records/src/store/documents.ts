// The system's own writes on documents (docs/design/part-15.md D7, 4.4; track T15D): what posts,
// prices or pays a document writes the system columns and rows of the typed tables through these
// functions, never with SQL of its own. Each works in the transaction it is given and leaves what a
// save of a person leaves: the row with its next version, the stored formulas, the history row, the
// links, the search row, the index entries, the unique keys and the files.
//
// LOCK ORDER, the same for everybody:
//   1. the document (`lockDocument`);
//   2. its lines, all of them at once and in id order (`readChildren` takes them so);
//   3. the legal entity (`for key share`: `assertPeriodOpen`, and the guard when it posts);
//   4. rows by key (`lockSystemRowsByKey`: the balances of products in warehouses), ALL that a change
//      needs in ONE call. It locks the stored ones in id order, as every other statement that locks
//      rows of a type does (the index fill, the recalculation), and then makes the missing ones in
//      ascending order of their key, its parts compared in the order the registry lists them;
//   5. the number counter.
// A change that writes several documents (a credit note and the invoice it credits) locks ALL of
// them first, with `lockDocument` in ascending id order, before any line and before any write: the
// recalculation of a page (`recalcComputed`) holds up to 500 documents in that order. Any other
// order ends in a deadlock (40P01), which nothing retries. So do two changes that write lines of one
// draft and then its header without `lockDocument`: each holds the document `for share` by then.
// A change that posts several documents takes their numbers in that same id order: each number may
// lock a counter of its own, and the first one taken is held until the change ends.
// The fill of the record index locks a page of lines in id order without their documents, so a
// change that writes several lines calls `readChildren` before it writes the first one; the order
// in which it writes them is then free. `writeSystemRows` locks the rows of its list the same way.
//
// THE CALLER of these functions runs them in the `apply` of its `commitChange`. Nothing here commits,
// opens a transaction, asks a policy, writes an audit row or emits an event. For every row written
// the caller's change must
//   - emit the event of write.ts, `record.created`, `record.updated` or `record.deleted` with
//     `{ typeId, id, version }`, or the stored rollups of other types and the workflows never hear of
//     it, and the stored totals of the type (store/rollup), which follow the change log these events
//     fill, stay wrong;
//   - be audited as the other record writes are (object kind `record`, the detail
//     `{ typeId, version, changes }`), or hidden fields are not cut for a reader of the log;
//   - pass a `ValidationError` that goes to a person through `forCaller` of system-fields.ts: these
//     functions know no person and name a field even when it is hidden from them.
import { type Actor, InvalidChangeError, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  ConflictError,
  FIELD_TYPES,
  type FieldDef,
  type FieldValue,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
} from '../contract.ts';
import { parsePattern } from '../model/pattern.ts';
import {
  documentTypeOf,
  fieldOfColumn,
  isSystemField,
  type TypedTableDef,
  typedTableOf,
  withDefaults,
  writtenOnce,
} from '../model/typed-tables.ts';
import { normalizeValue } from '../model/values.ts';
import { fieldSql } from '../sql/field-sql.ts';
import {
  afterRemove,
  afterSave,
  afterSaveMany,
  ofRow,
  type SavedRow,
  type WriteChanges,
} from './after-write.ts';
import { changedComputed, computeStored, hasStored, systemRow, txTime } from './computed.ts';
import {
  LOCK_RESTARTS_MAX,
  type LockedRow,
  lockParents,
  lockWithParents,
} from './document-locks.ts';
import { rowColumns, tableOf, toRow, UUID } from './get.ts';
import type { VersionRow } from './history.ts';
import { sameValue } from './merge.ts';
import { isNumbered, NoEntity, numberedAtPosting, numberOf } from './numbering.ts';
import { databaseRefusal, dropSystem, systemWriteSetting, tableDefaults } from './system-fields.ts';
import { insertRows, type NewRow, splitValues } from './write.ts';

/** What a system write works with: the caller's own transaction, and who it acts for. */
export interface SystemCtx {
  tx: TenantWriteTx;
  schema: SchemaView;
  /** Named in the history, in `updated_by`, and in `owner_id` and `created_by` of a new row. */
  actor: Actor;
  /** The time the rows are written at; default the time of the transaction. */
  now?: () => Date;
}

type StoredValues = Record<string, FieldValue | null>;
type RawRow = Parameters<typeof toRow>[1];

/** The most rows `readChildren` and `readSystemRows` answer and `writeSystemRows` takes. */
const CHILDREN_MAX = 1_000;
/**
 * The most keys of one `lockSystemRowsByKey`: a transfer of 1,000 products touches two balances of
 * each, and one call must name them all.
 */
const KEYS_MAX = 2_000;
/** Rows of one insert: a statement takes at most 65,535 parameters, an invoice about 65. */
const INSERT_ROWS = 500;

const invalid = (message: string): InvalidChangeError => new InvalidChangeError(message);
const answer = (type: RecordTypeDef, raw: RawRow): RecordRow =>
  toRow(type, raw, { values: (v) => v });
const fieldIn = (type: RecordTypeDef, id: string): FieldDef | undefined =>
  type.fields.find((f) => f.id === id);
const isComputed = (field: FieldDef): boolean =>
  field.computed !== undefined && field.computed !== null;

/** The type of `typeId` in the schema of the change. */
function knownType(c: SystemCtx, typeId: string): RecordTypeDef {
  const type = c.schema.types.find((t) => t.id === typeId);
  if (!type) throw new NotFoundError('unknown record type');
  return type;
}

/** The type and its table: a document table, a line table or a table whose rows the system makes. */
function typeOn(c: SystemCtx, typeId: string): { type: RecordTypeDef; table: TypedTableDef } {
  const type = knownType(c, typeId);
  const table = typedTableOf(type);
  if (!table || !(table.document || table.parent || table.rows === 'system')) {
    throw invalid(`${type.key} is on no table of documents`);
  }
  return { type, table };
}

/**
 * Refuses to change or lock rows of a type whose rows are written once: the app roles hold no
 * `UPDATE` on its table, so the database would refuse the lock itself (42501).
 */
function refuseWrittenOnce(type: RecordTypeDef): void {
  if (writtenOnce(type)) throw invalid(`the rows of ${type.key} are written once, never changed`);
}

/** The parent field of a line table, which `fieldId` must name. */
function parentFieldOf(type: RecordTypeDef, table: TypedTableDef, fieldId: string): FieldDef {
  const field = table.parent ? fieldOfColumn(type, table.parent.column) : null;
  if (field === null) throw invalid(`${type.key} is on no line table`);
  if (field.id !== fieldId) throw invalid(`${fieldId} is not the parent field of ${type.key}`);
  return field;
}

/**
 * `value` of the field `id` in its stored form, checked as a sent value is: a field the type has not,
 * a computed field, `undefined` and a value of the wrong form are `InvalidChangeError`. The options
 * of a choice are not asked: a tenant may have patched them away, and the table checks its own.
 */
function storedValue(
  type: RecordTypeDef,
  id: string,
  value: FieldValue | null | undefined,
): FieldValue | null {
  const field = fieldIn(type, id);
  if (!field) throw invalid(`${type.key} has no field ${id}`);
  if (isComputed(field)) throw invalid(`${type.key}.${field.key} is computed`);
  if (value === undefined) throw invalid(`${type.key}.${field.key} is undefined`);
  const chosen = (Array.isArray(value) ? value : [value]).filter((v) => typeof v === 'string');
  const options = [...new Set(chosen)].map((v) => ({ id: v }));
  const choice = field.type === 'choice' || field.type === 'multiChoice';
  const result = normalizeValue(choice ? { ...field, options } : field, value);
  if (!result.ok) throw invalid(`${type.key}.${field.key}: ${result.code}`);
  return result.value;
}

/** `values` as `storedValue` takes each; none for a column that is never empty is its default. */
function storedForm(type: RecordTypeDef, values: StoredValues): StoredValues {
  const out: StoredValues = {};
  for (const [id, value] of Object.entries(values)) out[id] = storedValue(type, id, value);
  return withDefaults(type, out);
}

/**
 * The SQL condition over `r` that the column of the field `id` has the value `wanted`, or one of a
 * list of them; its parameter is added to `params`. A field in no column, one that holds a list, and
 * no value: `InvalidChangeError`.
 */
function columnIs(
  type: RecordTypeDef,
  id: string,
  wanted: FieldValue | readonly FieldValue[],
  params: unknown[],
): string {
  const field = fieldIn(type, id);
  if (!field) throw invalid(`${type.key} has no field ${id}`);
  const { kind } = FIELD_TYPES[field.type];
  if (field.column === undefined || kind === 'jsonb') {
    throw invalid(`${type.key}.${field.key} is no column of one value`);
  }
  const many = Array.isArray(wanted);
  const values = ((many ? wanted : [wanted]) as readonly FieldValue[]).map((v) =>
    storedValue(type, id, v),
  );
  if (values.includes(null)) throw invalid(`${type.key}.${field.key} is compared with no value`);
  const { sql, currencySql } = fieldSql(type, id);
  const mark = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  if (kind === 'money') {
    return `(${sql}, ${currencySql}) in (select e.amount, e.currency
        from jsonb_to_recordset(${mark(JSON.stringify(values))}::jsonb) as e(amount bigint, currency text))`;
  }
  if (!many) return `${sql} = ${mark(values[0])}::${kind}`;
  return `${sql} = any(array(select e.v::${kind}
        from jsonb_array_elements_text(${mark(JSON.stringify(values))}::jsonb) as e(v)))`;
}

/** The documents each transaction took a number for (`takePostingNumber`). */
const numbered = new WeakMap<TenantWriteTx, Set<string>>();

/** The transactions in which a system write runs. */
const running = new WeakSet<TenantWriteTx>();

/**
 * Runs one system write; a second one of the same transaction that starts before it ended
 * (`Promise.all`) is refused, because the setting of the first would cover the statements between
 * those of the second. A write of a person must not run beside a system write either: this cannot
 * see it.
 */
async function alone<R>(c: SystemCtx, write: () => Promise<R>): Promise<R> {
  if (running.has(c.tx)) throw invalid('system writes of one transaction run one after another');
  running.add(c.tx);
  try {
    return await write();
  } finally {
    running.delete(c.tx);
  }
}

/**
 * Runs the writing statements of one function with the setting `erp.document_write`: on directly
 * before them, off directly after them. After a failed statement the transaction is aborted and
 * takes no statement; a rollback to a savepoint of the caller, which is older than the setting,
 * switches it off. An error before the statement reached the database leaves the transaction
 * alive, so the reset is tried after every failure. The database's refusals are the store's own.
 */
async function asSystem<R>(
  c: SystemCtx,
  type: RecordTypeDef,
  statements: () => Promise<R>,
): Promise<R> {
  await systemWriteSetting(c.tx, true);
  let result: R;
  try {
    result = await statements();
  } catch (error) {
    await systemWriteSetting(c.tx, false).catch(() => {});
    throw databaseRefusal(type, error) ?? error;
  }
  await systemWriteSetting(c.tx, false);
  return result;
}

/** The time of the rows, or null for the time of the transaction. */
const timeOf = (c: SystemCtx): string | null => c.now?.().toISOString() ?? null;

/** The changed `save` formulas of the row that `raw` with `patch` over it will be. */
async function formulasOf(
  c: SystemCtx,
  type: RecordTypeDef,
  raw: RawRow,
  patch: StoredValues,
  at: string | null,
): Promise<StoredValues> {
  if (!hasStored(c.schema, type)) return {};
  const row = {
    ...systemRow(type, raw, patch, at ?? (await txTime(c.tx))),
    updatedBy: c.actor.userId,
  };
  const now = c.now ?? (() => new Date());
  const computed = computeStored({ schema: c.schema, now, actor: c.actor }, type, row, {
    system: true,
  });
  return dropSystem(type, changedComputed(raw.vals ?? {}, computed));
}

/**
 * The statement of an update of `store/write.ts` on the locked row `raw`: `patch` in its columns and
 * in `extra`, the next version, the actor. `more` are further items of the `set` list.
 */
async function updateRow(
  c: SystemCtx,
  type: RecordTypeDef,
  raw: RawRow,
  patch: StoredValues,
  at: string | null,
  more: readonly string[] = [],
): Promise<RawRow> {
  const { cols, json, jsonColumn } = splitValues(type, patch, c.tx.storage.records === 'split');
  const params: unknown[] = [c.actor.userId, at];
  const sets = [
    ...more,
    'updated_at = coalesce($2::timestamptz, now())',
    'updated_by = $1::uuid',
    'version = r.version + 1',
  ];
  for (const col of cols) {
    params.push(col.value);
    sets.push(`${col.column} = $${params.length}::${col.cast}`);
  }
  if (Object.keys(json).length > 0) {
    params.push(JSON.stringify(json));
    sets.push(`${jsonColumn} = jsonb_strip_nulls(r.${jsonColumn} || $${params.length}::jsonb)`);
  }
  const base = params.length;
  const [after] = await c.tx.query<RawRow & Record<string, unknown>>(
    `update ${tableOf(type)} as r set ${sets.join(', ')}
      where r.type_id = $${base + 1}::uuid and r.id = $${base + 2}::uuid
        and r.deleted_at is null and r.version = $${base + 3}::int
      returning ${rowColumns(type)}`,
    [...params, type.id, raw.id, Number(raw.version)],
  );
  if (!after) throw new Error(`a locked row of ${type.key} was not updated`);
  return after;
}

/** The history row of a write, as a save of the actor writes it. */
const versionOf = (
  c: SystemCtx,
  type: RecordTypeDef,
  raw: RawRow,
  action: VersionRow['action'],
  changes: WriteChanges,
): VersionRow => ({
  typeId: type.id,
  recordId: raw.id,
  version: Number(raw.version),
  action,
  changes,
  actorUserId: c.actor.userId,
  actorStaffId: c.actor.staffId,
});

/**
 * Refuses a given value the column did not keep (`numeric(7,4)` rounds): the formulas were computed
 * on it and the same value sent again would be a change every time.
 */
function refuseRounded(type: RecordTypeDef, raw: RawRow, given: StoredValues): void {
  for (const [id, value] of Object.entries(given)) {
    if (!sameValue(raw.vals?.[id] ?? null, value)) {
      throw invalid(`${type.key}.${fieldIn(type, id)?.key} does not hold the value it was given`);
    }
  }
}

/** What the steps after an update take: the history row lists `patch`, old and new values. */
function savedRow(
  c: SystemCtx,
  type: RecordTypeDef,
  before: RawRow,
  after: RawRow,
  patch: StoredValues,
): SavedRow {
  const changes: WriteChanges = {};
  for (const [id, value] of Object.entries(patch)) {
    changes[id] = [before.vals?.[id] ?? null, value];
  }
  const version = versionOf(c, type, after, 'update', changes);
  return { id: after.id, raw: after, changes, version };
}

/** `rows` with an id each and their stored formulas, computed on the row as it is inserted. */
async function newRows(
  c: SystemCtx,
  type: RecordTypeDef,
  rows: readonly StoredValues[],
  at: string | null,
): Promise<NewRow[]> {
  // What the table fills itself; a choice is taken as it is, whatever options the tenant left.
  const asText = (f: FieldDef): FieldDef => (f.type === 'choice' ? { ...f, type: 'text' } : f);
  const computes = rows.length > 0 && hasStored(c.schema, type);
  const defaults = computes
    ? await tableDefaults(c.tx, { ...type, fields: type.fields.map(asText) })
    : {};
  const made = at ?? (computes ? await txTime(c.tx) : '');
  const out: NewRow[] = [];
  for (const given of rows) {
    const id = newId();
    // A null is kept for a column only, where it stands against the table's default.
    const values = Object.fromEntries(
      Object.entries(given).filter(([key, v]) => v !== null || fieldIn(type, key)?.column),
    );
    const blank: RawRow = {
      id,
      owner_id: c.actor.userId,
      created_at: made,
      created_by: c.actor.userId,
      updated_at: made,
      updated_by: c.actor.userId,
      version: 0,
      vals: defaults,
    };
    out.push({ id, values: { ...values, ...(await formulasOf(c, type, blank, values, made)) } });
  }
  return out;
}

/**
 * Inserts `rows`, `INSERT_ROWS` in a statement. With `liveKey`, the columns of a declared key, a row
 * whose key a live row has already is left out (`insertRows`), and all rows go in one statement: at
 * most `KEYS_MAX`, and a stock balance, the one table with a key, takes at most 14 parameters, so
 * 28,000 of the 65,535 a statement may have (a test counts them).
 */
async function insertAll(
  c: SystemCtx,
  type: RecordTypeDef,
  rows: readonly NewRow[],
  at: string | null,
  liveKey: readonly string[] | null = null,
): Promise<RawRow[]> {
  const out: RawRow[] = [];
  const size = liveKey === null ? INSERT_ROWS : KEYS_MAX;
  for (let from = 0; from < rows.length; from += size) {
    const page = rows.slice(from, from + size);
    out.push(...(await insertRows(c.tx, type, c.actor.userId, page, at, liveKey)));
  }
  return out;
}

/** What the steps after an insert take: every stored value is in the history row, the table's own too. */
function insertedRow(c: SystemCtx, type: RecordTypeDef, raw: RawRow): SavedRow {
  const changes: WriteChanges = {};
  for (const [id, value] of Object.entries(raw.vals ?? {})) changes[id] = [null, value];
  return { id: raw.id, raw, changes, version: versionOf(c, type, raw, 'create', changes) };
}

/** The steps after the statement of a write: `afterSave` for one row, `afterSaveMany` for more. */
async function afterRows(
  c: SystemCtx,
  type: RecordTypeDef,
  rows: readonly SavedRow[],
  refusal?: Parameters<typeof afterSaveMany>[3],
): Promise<void> {
  const [only] = rows;
  if (only === undefined) return;
  if (rows.length > 1) await afterSaveMany(c.tx, type, rows, refusal);
  else await afterSave(c.tx, type, only.id, only.raw, only.changes, only.version);
}

/**
 * The live lines of the document `parentId`, locked in id order in one statement: the order of the
 * index fill. The document is locked before (by the caller, or `for share` by `readChildren`).
 */
async function lockedLines(
  c: SystemCtx,
  type: RecordTypeDef,
  parent: FieldDef,
  parentId: string,
  limit: number | null,
): Promise<RawRow[]> {
  return c.tx.query<RawRow & Record<string, unknown>>(
    `select ${rowColumns(type)} from ${tableOf(type)} r
      where r.type_id = $1::uuid and ${fieldSql(type, parent.id).sql} = $2::uuid and r.deleted_at is null
      order by r.id
      limit $3::int
      for update of r`,
    [type.id, parentId, limit],
  );
}

/**
 * The live document `id` with every value and its status, locked `for update` until the transaction
 * ends; null when this tenant has no such live document. The first call of every change that writes
 * a document or its lines; several documents in ascending id order (the head of this file). It
 * writes nothing, so it asks no event of the caller.
 */
export async function lockDocument(
  c: SystemCtx,
  typeId: string,
  id: string,
): Promise<(RecordRow & { status: string }) | null> {
  const { type, table } = typeOn(c, typeId);
  if (!table.document) throw invalid(`${type.key} is on no document table`);
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  const { rows } = await lockWithParents(c.tx, type, [id]);
  const [raw] = rows;
  return raw ? { ...answer(type, raw), status: String(raw.doc_status) } : null;
}

/**
 * The live lines (or system rows) of the document `parentId`, with every value, by `position` when
 * the table has one (none last) and then by id. More than `limit` (default and at most 1,000) are an
 * `InvalidChangeError`, never a part of them: a total over some of the lines would be wrong.
 *
 * All of them are locked `for update`, in id order and after their document, so the caller may write
 * them in any order (the head of this file). Call `lockDocument` first: without it another change
 * can add a line meanwhile. It writes nothing, so it asks no event of the caller. Rows that are
 * written once cannot be locked: `InvalidChangeError`; `readSystemRows` reads them.
 */
export async function readChildren(
  c: SystemCtx,
  childTypeId: string,
  parentFieldId: string,
  parentId: string,
  limit: number = CHILDREN_MAX,
): Promise<RecordRow[]> {
  const { type, table } = typeOn(c, childTypeId);
  refuseWrittenOnce(type);
  const parent = parentFieldOf(type, table, parentFieldId);
  if (!Number.isInteger(limit) || limit < 1 || limit > CHILDREN_MAX) {
    throw invalid(`the limit is a whole number, 1 to ${CHILDREN_MAX}`);
  }
  if (typeof parentId !== 'string' || !UUID.test(parentId)) return [];
  await lockParents(c.tx, type, [parentId]);
  const raws = await lockedLines(c, type, parent, parentId, limit + 1);
  if (raws.length > limit) throw invalid(`the document has more than ${limit} rows of ${type.key}`);
  const order = Object.hasOwn(table.columns, 'position') ? fieldOfColumn(type, 'position') : null;
  const at = (raw: RawRow): number => {
    const position = order === null ? undefined : raw.vals?.[order.id];
    return typeof position === 'number' ? position : Number.POSITIVE_INFINITY;
  };
  // The rows come in id order, and the sort is stable; two rows without a position are equal.
  const sorted = [...raws].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
  return sorted.map((raw) => answer(type, raw));
}

/**
 * Refuses new lines of a deleted document, as `checkParents` does for a person: the guard takes a
 * deleted draft for a parent, so that its lines can be deleted with it. Asked after the documents
 * `ids` were locked; an id that names none is left to the guard.
 */
async function refuseDeletedParents(
  c: SystemCtx,
  table: string,
  ids: readonly string[],
): Promise<void> {
  const document = documentTypeOf(c.schema, table);
  if (document === null || ids.length === 0) return;
  const gone = await c.tx.query(
    `select 1 from ${tableOf(document)} r
      where r.tenant_id = $1::uuid and r.id = any($2::uuid[]) and r.deleted_at is not null
      limit 1`,
    [c.tx.tenantId, [...new Set(ids)]],
  );
  if (gone.length > 0) throw new ValidationError([{ path: 'id', code: 'document_parent' }]);
}

/** True for a field `fillEmpty` never takes: the number of the document was taken for these. */
function neverFilled(table: TypedTableDef, field: FieldDef): boolean {
  const { document, parent } = table;
  const fixed = [document?.dateColumn, document?.entityColumn, parent?.column];
  const chosen = field.column !== undefined && fixed.includes(field.column);
  return chosen || isComputed(field) || isNumbered(field);
}

/** One row of a system write, as its caller sent it. */
interface SentRow {
  id: string;
  values: StoredValues;
  expectedVersion?: number;
}

/** What a row takes, checked as far as it can be without the stored row. */
function checkSent(type: RecordTypeDef, table: TypedTableDef, row: SentRow, fillEmpty: boolean) {
  const given = storedForm(type, row.values);
  const filled = type.fields.filter((f) => Object.hasOwn(given, f.id) && !isSystemField(type, f));
  for (const field of filled) {
    if (!fillEmpty || neverFilled(table, field)) {
      throw invalid(`the system does not write ${type.key}.${field.key}`);
    }
  }
  if (typeof row.id !== 'string' || !UUID.test(row.id)) throw new NotFoundError('record not found');
  return { given, filled };
}

/** Refuses a number on a draft: it can be deleted, and its number with it, a gap in the series. */
function refuseDraftNumber(type: RecordTypeDef, given: StoredValues, status = 'draft'): void {
  const sent = (column: string) => given[fieldOfColumn(type, column)?.id ?? ''] ?? null;
  if (sent('number') !== null && (sent('status') ?? status) === 'draft') {
    throw invalid(`${type.key}: the number is written in the call that posts the document`);
  }
}

/** What `sent` changes on the locked row `before`, whose document has the state `status`. */
function changesOn(
  type: RecordTypeDef,
  table: TypedTableDef,
  before: LockedRow,
  status: string | undefined,
  { given, filled }: ReturnType<typeof checkSent>,
  expectedVersion: number | undefined,
): StoredValues {
  if (expectedVersion !== undefined && Number(before.version) !== expectedVersion) {
    throw new ConflictError(answer(type, before));
  }
  // The document of a system row is a system column too; another one would be locked too late.
  const parent = table.parent ? fieldOfColumn(type, table.parent.column) : null;
  if (parent && Object.hasOwn(given, parent.id) && given[parent.id] !== before.doc_parent) {
    throw invalid(`a row of ${type.key} stays with its document`);
  }
  for (const field of filled) {
    const was = before.vals?.[field.id] ?? '';
    if (status !== 'draft' || was !== '') {
      throw invalid(`${type.key}.${field.key} is filled on a draft, when it is empty`);
    }
  }
  if (table.document) refuseDraftNumber(type, given, status);
  return changedComputed(before.vals ?? {}, given);
}

/** A row that changes: `changed` is what its caller sent, `patch` has the stored formulas too. */
interface RowWrite {
  before: LockedRow;
  changed: StoredValues;
  patch: StoredValues;
}

/**
 * `updateRow` for several rows, in one statement; answers them in the order of `writes`. The values
 * travel as one JSON array and get the types of their columns; a column that only some of the rows
 * name stays as it is in the others.
 */
async function updateRows(
  c: SystemCtx,
  type: RecordTypeDef,
  writes: readonly RowWrite[],
  at: string | null,
): Promise<RawRow[]> {
  const [first] = writes;
  if (first && writes.length === 1)
    return [await updateRow(c, type, first.before, first.patch, at)];
  const casts = new Map<string, string>();
  const sent = writes.map(({ before, patch }) => {
    const { cols, json } = splitValues(type, patch, c.tx.storage.records === 'split');
    for (const col of cols) casts.set(col.column, col.cast);
    const named = Object.fromEntries(cols.map((col) => [col.column, col.value]));
    return { id: before.id, version: Number(before.version), cols: named, json };
  });
  // `splitValues` checked the names of the columns.
  const sets = [...casts].map(
    ([column, cast]) =>
      `${column} = case when e.cols ? '${column}' then (e.cols ->> '${column}')::${cast}
                   else r.${column} end`,
  );
  const stored = await c.tx.query<RawRow & Record<string, unknown>>(
    `update ${tableOf(type)} as r
        set updated_at = coalesce($2::timestamptz, now()), updated_by = $1::uuid,
            version = r.version + 1,
            extra = case when e.json = '{}'::jsonb then r.extra
                    else jsonb_strip_nulls(r.extra || e.json) end${sets.map((s) => `, ${s}`).join('')}
       from jsonb_to_recordset($3::jsonb) as e(id uuid, version int, cols jsonb, json jsonb)
      where r.tenant_id = $4::uuid and r.type_id = $5::uuid and r.id = e.id
        and r.deleted_at is null and r.version = e.version
      returning ${rowColumns(type)}`,
    [c.actor.userId, at, JSON.stringify(sent), c.tx.tenantId, type.id],
  );
  const byId = new Map(stored.map((raw) => [raw.id, raw]));
  return writes.map(({ before }) => {
    const after = byId.get(before.id);
    if (!after) throw new Error(`a locked row of ${type.key} was not updated`);
    return after;
  });
}

const ROWS_SAVEPOINT = 'erp_system_rows';

/** Whether the database refused a value of a row, not its document: a check, or a number too large. */
const refusesValue = (error: unknown): boolean =>
  error instanceof ValidationError
    ? error.issues.some((i) => i.path !== 'id')
    : (error as { code?: unknown } | null)?.code === '22003';

/** Runs `write` in a savepoint: when it fails, nothing of it is left and a statement can follow. */
async function whole<R>(c: SystemCtx, write: () => Promise<R>): Promise<R> {
  await c.tx.query(`savepoint ${ROWS_SAVEPOINT}`);
  try {
    const result = await write();
    await c.tx.query(`release savepoint ${ROWS_SAVEPOINT}`);
    return result;
  } catch (error) {
    // A transaction that is over (its time ran out) takes no statement: the first error is the answer.
    await c.tx.query(`rollback to savepoint ${ROWS_SAVEPOINT}`).catch(() => {});
    throw error;
  }
}

/**
 * The first of `writes` whose value the table refuses. The database does not say which row of a
 * statement it refused, so half of them is tried again and taken back, then half of the rest.
 */
async function refusedOf(
  c: SystemCtx,
  type: RecordTypeDef,
  writes: readonly RowWrite[],
  at: string | null,
): Promise<string> {
  const passed = new Error('taken back');
  let left = writes;
  while (left.length > 1) {
    const half = left.slice(0, Math.ceil(left.length / 2));
    const passes = await whole(c, async () => {
      await asSystem(c, type, () => updateRows(c, type, half, at));
      throw passed;
    }).catch((error: unknown) => {
      if (error !== passed && !refusesValue(error)) throw error;
      return error === passed;
    });
    left = passes ? left.slice(half.length) : half;
  }
  return left[0]?.before.id ?? '';
}

/**
 * The write behind `writeSystemColumns` (one row, `batch` false) and `writeSystemRows` (`batch`: in
 * a savepoint, and the refusal of a row names it).
 */
async function writeRows(
  c: SystemCtx,
  type: RecordTypeDef,
  table: TypedTableDef,
  rows: readonly SentRow[],
  fillEmpty: boolean,
  batch: boolean,
): Promise<RecordRow[]> {
  /** `check` of each row, in the order given. */
  const each = <R>(check: (row: SentRow, i: number) => R): R[] =>
    rows.map((row, i) => {
      try {
        return check(row, i);
      } catch (error) {
        throw batch ? ofRow(error, row.id) : error;
      }
    });
  const sent = each((row) => checkSent(type, table, row, fillEmpty));
  const ids = rows.map((row) => row.id);
  const { rows: locked, parents } = await lockWithParents(c.tx, type, ids);
  const byId = new Map(locked.map((raw) => [raw.id, raw]));
  const stored = each(({ id }): LockedRow => {
    const raw = byId.get(id);
    if (!raw) throw new NotFoundError('record not found');
    return raw;
  });
  const [first] = stored;
  if (!first) return [];
  if (stored.some((raw) => raw.doc_parent !== first.doc_parent)) {
    throw invalid(`the rows of ${type.key} are not all of one document`);
  }
  const status = table.parent ? parents.get(first.doc_parent ?? '') : first.doc_status;
  const changes = each((row, i) =>
    changesOn(
      type,
      table,
      stored[i] as LockedRow,
      status,
      sent[i] as ReturnType<typeof checkSent>,
      row.expectedVersion,
    ),
  );
  const at = timeOf(c);
  // A document that is not a draft, and a line of one, is fixed with its stored formulas.
  const fixed = (table.document || table.parent) && status !== 'draft';
  const writes: RowWrite[] = [];
  let made = at;
  for (const [i, changed] of changes.entries()) {
    if (Object.keys(changed).length === 0) continue;
    const before = stored[i] as LockedRow;
    // Read once: a stored formula reads its own row and the time, no other record.
    if (!fixed && hasStored(c.schema, type)) made ??= await txTime(c.tx);
    const formulas = fixed ? {} : await formulasOf(c, type, before, changed, made);
    writes.push({ before, changed, patch: { ...changed, ...formulas } });
  }
  if (writes.length === 0) return stored.map((raw) => answer(type, raw));

  let refused: unknown;
  const write = async (): Promise<RawRow[]> => {
    const after = await asSystem(c, type, () => updateRows(c, type, writes, at)).catch(
      (error: unknown) => {
        refused = error;
        throw error;
      },
    );
    const saved = writes.map(({ before, changed, patch }, i) => {
      const raw = after[i] as RawRow;
      try {
        refuseRounded(type, raw, changed);
      } catch (error) {
        throw batch ? ofRow(error, raw.id) : error;
      }
      return savedRow(c, type, before, raw, patch);
    });
    await afterRows(c, type, saved);
    return after;
  };
  const after = await (batch ? whole(c, write) : write()).catch(async (error: unknown) => {
    // A refusal at `id` is that of the document, the same for every row.
    if (!batch || error !== refused || !refusesValue(error)) throw error;
    throw ofRow(error, await refusedOf(c, type, writes, at));
  });
  const written = new Map(after.map((raw) => [raw.id, raw]));
  return stored.map((raw) => answer(type, written.get(raw.id) ?? raw));
}

/**
 * Writes system columns of one row as the system: the changed `values` (by field id, in stored form,
 * null for none), the stored formulas of a row that is not fixed yet, `version` + 1 and the actor, in
 * one statement and one history row; answers the row as it is then. Nothing changed: nothing is
 * written, and the row comes back with the version it had. No live row: `NotFoundError`. Another
 * version than `expectedVersion`: `ConflictError`. A field of a person, another document for a
 * system row, and a type whose rows are written once: `InvalidChangeError`. What the guards refuse
 * (a posted document, a closed period, a number that is taken): `ValidationError`.
 *
 * `fillEmpty` is the one exception, for the posting: `values` may then name fields of a person too,
 * as long as the row is a draft, or a line of one, and each such field is empty. Never the document's
 * date or company, a line's document, a computed or a numbered field.
 *
 * The caller must emit `record.updated` with `{ typeId, id, version }` when the version rose, and
 * audit the write as a record write (the head of this file).
 */
export async function writeSystemColumns(
  c: SystemCtx,
  typeId: string,
  id: string,
  values: StoredValues,
  opts: { expectedVersion?: number; fillEmpty?: boolean } = {},
): Promise<RecordRow> {
  return alone(c, async () => {
    const { type, table } = typeOn(c, typeId);
    refuseWrittenOnce(type);
    const row = { id, values, expectedVersion: opts.expectedVersion };
    const [written] = await writeRows(c, type, table, [row], opts.fillEmpty === true, false);
    if (!written) throw new NotFoundError('record not found');
    return written;
  });
}

/**
 * `writeSystemColumns` for up to 1,000 rows of one type and one document (lines, or rows only the
 * system makes; of a document table one row), in a number of statements that does not grow with the
 * rows: what it checks, writes and leaves of each row is the same. The rows come back in the order
 * given; one that changes nothing is not written and keeps its version. The document and then all
 * rows are locked at once, in id order, whatever the order given.
 *
 * One refused row refuses the call, and nothing of it is written, also when the caller goes on after
 * the refusal; what the database itself refused fails the whole change at its commit. No rows: `[]`.
 * More than 1,000 rows, an id named twice, rows of several documents and a type whose rows are written
 * once: `InvalidChangeError`.
 *
 * WHICH ROW: the refusal of one row is the error of `writeSystemColumns` (the database's own for a
 * number too large for its column, SQLSTATE 22003) with one property more, `rowId`, the id as the
 * caller gave it. A refusal without `rowId` is not of one row: the list itself, or the document
 * (`document_posted` and the other codes at the path `id`). For an id of another tenant it is the
 * `NotFoundError` of an id that does not exist.
 *
 * The caller must emit `record.updated` with `{ typeId, id, version }` for each row whose version
 * rose, and audit the writes as record writes (the head of this file).
 */
export async function writeSystemRows(
  c: SystemCtx,
  typeId: string,
  rows: readonly { id: string; values: StoredValues; expectedVersion?: number }[],
  opts: { fillEmpty?: boolean } = {},
): Promise<RecordRow[]> {
  return alone(c, async () => {
    const { type, table } = typeOn(c, typeId);
    refuseWrittenOnce(type);
    if (rows.length === 0) return [];
    const most = table.document ? 1 : CHILDREN_MAX;
    if (rows.length > most) throw invalid(`more than ${most} rows of ${type.key} in one call`);
    const ids = new Set(rows.map((row) => row.id));
    if (ids.size < rows.length) throw invalid(`a row of ${type.key} is named twice`);
    return writeRows(c, type, table, rows, opts.fillEmpty === true, true);
  });
}

/**
 * Inserts rows as the system and answers their ids, in the order of `rows`: rows only the system
 * makes, drafts of a document, lines of a live draft. `values` are by field id, in stored form; a
 * field without one takes the default of its table. The stored formulas are computed, and each row
 * has its history row. The actor owns the rows. The lines of a document go in ONE call: a list is
 * inserted `INSERT_ROWS` rows in a statement, and the steps after it are taken for all rows at once.
 * One refused row refuses the call, and nothing of it is written.
 *
 * It is no `create` of the store: the caller gives every value the row needs. Required fields, rules,
 * default formulas, the default company and the numbers of a tenant's own numbered fields are not
 * asked and not given.
 *
 * The caller must emit `record.created` with `{ typeId, id, version: 1 }` for each id, and audit the
 * writes as record writes (the head of this file).
 */
export async function insertSystemRows(
  c: SystemCtx,
  typeId: string,
  rows: { values: StoredValues }[],
): Promise<string[]> {
  return alone(c, async () => {
    const { type, table } = typeOn(c, typeId);
    const given = rows.map((row) => storedForm(type, row.values));
    const status = table.document ? fieldOfColumn(type, 'status')?.id : undefined;
    if (status !== undefined && given.some((v) => (v[status] ?? 'draft') !== 'draft')) {
      throw invalid(`a new ${type.key} is a draft`);
    }
    if (table.document) for (const values of given) refuseDraftNumber(type, values);
    if (table.parent) {
      // The documents before the lines, all at once: the guard would lock them row by row.
      const parent = fieldOfColumn(type, table.parent.column)?.id ?? '';
      const ids = given.map((v) => v[parent]).filter((v) => typeof v === 'string');
      await lockParents(c.tx, type, ids);
      await refuseDeletedParents(c, table.parent.table, ids);
    }
    const at = timeOf(c);
    const made = await newRows(c, type, given, at);
    if (made.length === 0) return [];
    const write = async () => {
      const raws = await asSystem(c, type, () => insertAll(c, type, made, at));
      for (const [i, raw] of raws.entries()) refuseRounded(type, raw, given[i] as StoredValues);
      const saved = raws.map((raw) => insertedRow(c, type, raw));
      // The caller never saw the ids of these rows, so a refusal does not name one.
      await afterRows(c, type, saved, (error) => error);
    };
    await (made.length > 1 ? whole(c, write) : write());
    return made.map((row) => row.id);
  });
}

/** What `key` gives of a declared key of the table: its columns, as the registry lists them. */
function declaredKey(
  type: RecordTypeDef,
  table: TypedTableDef,
  key: StoredValues,
): readonly string[] {
  const named = Object.entries(key).map(([id, value]) => {
    const field = fieldIn(type, id);
    // A unique index takes two empty values for different ones: it would let two such rows stand.
    if (value === null) throw invalid(`the key of a ${type.key} has an empty ${field?.key}`);
    return field?.column;
  });
  const columns = (table.keys ?? []).find(
    (k) => k.length === named.length && k.every((column) => named.includes(column)),
  );
  if (columns === undefined) throw invalid(`these fields are no declared key of ${type.key}`);
  return columns;
}

/** One key of a `lockSystemRowsByKey`: its values in the order of the key's columns, and its new row. */
interface WantedKey {
  parts: FieldValue[];
  given: StoredValues;
}

/** The order of two keys: part by part. The parts are in stored form, so equal keys compare as 0. */
function compareKeys(a: WantedKey, b: WantedKey): number {
  const i = a.parts.findIndex((part, n) => part !== b.parts[n]);
  if (i < 0) return 0;
  return (a.parts[i] as FieldValue) < (b.parts[i] as FieldValue) ? -1 : 1;
}

/** `keys` with `init`, checked; `columns` are those of the declared key they all name. */
function wantedKeys(
  type: RecordTypeDef,
  table: TypedTableDef,
  keys: readonly StoredValues[],
  init: StoredValues | readonly StoredValues[],
): { wanted: WantedKey[]; columns: readonly string[] } {
  const each = Array.isArray(init) ? (init as readonly StoredValues[]) : null;
  if (each && each.length !== keys.length) throw invalid('`init` is one object, or one per key');
  const shared = each ? null : storedForm(type, init as StoredValues);
  let columns: readonly string[] = [];
  const wanted = keys.map((key, i) => {
    const held = storedForm(type, key);
    const declared = declaredKey(type, table, held);
    if (i > 0 && declared !== columns) throw invalid(`two different keys of ${type.key}`);
    columns = declared;
    const rest = shared ?? storedForm(type, each?.[i] ?? {});
    for (const id of Object.keys(rest)) {
      if (Object.hasOwn(held, id)) {
        throw invalid(`${type.key}.${fieldIn(type, id)?.key} is given by the key`);
      }
    }
    const given = { ...rest, ...held };
    for (const [column, { required }] of Object.entries(table.columns)) {
      const field = fieldOfColumn(type, column);
      if (required && (given[field?.id ?? ''] ?? null) === null) {
        throw invalid(`a new ${type.key} needs a value of ${field?.key ?? column}`);
      }
    }
    const parts = columns.map((col) => held[fieldOfColumn(type, col)?.id ?? ''] as FieldValue);
    return { parts, given };
  });
  return { wanted, columns };
}

/**
 * The live rows with one of the keys `wanted`, locked `for update` by one statement in id order, each
 * at the place of its key; none at the place of a key without a row.
 */
async function lockedByKeys(
  c: SystemCtx,
  type: RecordTypeDef,
  columns: readonly string[],
  wanted: readonly WantedKey[],
): Promise<(RawRow | undefined)[]> {
  const parts = columns.map((column, k) => {
    const field = fieldOfColumn(type, column);
    if (!field) throw new Error(`${type.key} has no field on ${column}`);
    return { sql: fieldSql(type, field.id).sql, name: `k${k}`, kind: FIELD_TYPES[field.type].kind };
  });
  const list = wanted.map((key, n) => ({
    n,
    ...Object.fromEntries(parts.map(({ name }, k) => [name, key.parts[k]])),
  }));
  const raws = await c.tx.query<RawRow & Record<string, unknown>>(
    `select ${rowColumns(type)}, e.n as key_place
       from jsonb_to_recordset($3::jsonb) as e(n int, ${parts.map((p) => `${p.name} ${p.kind}`).join(', ')})
       join ${tableOf(type)} r on ${parts.map((p) => `${p.sql} = e.${p.name}`).join(' and ')}
      where r.tenant_id = $1::uuid and r.type_id = $2::uuid and r.deleted_at is null
      order by r.id
      for update of r`,
    [c.tx.tenantId, type.id, JSON.stringify(list)],
  );
  const out: (RawRow | undefined)[] = wanted.map(() => undefined);
  for (const raw of raws) out[Number(raw.key_place)] = raw;
  return out;
}

/** The savepoint of `lockSystemRowsByKey` is taken back: another change made one of the rows. */
const KEY_TAKEN = new Error('a key was taken meanwhile');

/**
 * The one live row of each of `keys`, in the order given, locked `for update` until the transaction
 * ends; the ones that are missing are made first, from `init` and their key. For a table whose rows
 * only the system makes. A key (field id to stored value) names exactly the fields of one entry of
 * the table's `keys`; `init`, one for all or one per key, names other fields only, and between them
 * they give every column the registry marks `required`. Else, and for a key named twice or more than
 * 2,000 keys, `InvalidChangeError`, before anything is read, also when the rows exist. A row that
 * exists comes back as it is stored: nothing of `init` is written to it. No keys: `[]`.
 *
 * A new row is written as `insertSystemRows` writes one, with its stored formulas, search row, index
 * entries, links and history row. Two changes that make the row of one key at once get one row: the
 * second waits for the first, then locks the row the first one made; when the first is rolled back,
 * it makes the row itself. A deleted row does not hold its key: the next call makes a new row.
 *
 * WHY IT DOES NOT DEADLOCK: the rows that exist are locked by one statement in id order, the order of
 * everybody who locks rows of a type; the missing ones are inserted by one more, in the order of
 * their key, and such an insert waits only for others that insert. When it finds a key taken, the
 * call gives back every lock and row it has (a savepoint) and starts again: locking that row now,
 * after the others, would be out of order. So a change names ALL its keys in ONE call, after the
 * legal entity and before the number counter (the head of this file); a second call for further keys
 * is out of order too. The number of statements does not grow with the keys.
 *
 * `created` is true only for the call whose insert took hold. NO EVENT IS SENT HERE, as nowhere in
 * this file: for each row with `created` true the caller must emit `record.created` with
 * `{ typeId, id, version: 1 }` (the form of store/write.ts) in its `commitChange`, and audit the
 * write as a record write; else stored rollups, workflows and the jobs on new rows never hear of it.
 * What the database refuses of a new row refuses the call, without saying which row, and leaves
 * nothing of it.
 */
export async function lockSystemRowsByKey(
  c: SystemCtx,
  typeId: string,
  keys: readonly Record<string, FieldValue>[],
  init: Record<string, FieldValue | null> | readonly Record<string, FieldValue | null>[],
): Promise<{ row: RecordRow; created: boolean }[]> {
  return alone(c, async () => {
    const { type, table } = typeOn(c, typeId);
    if (table.rows !== 'system' || table.parent) {
      throw invalid(`the rows of ${type.key} are not the system's, or lines of a document`);
    }
    refuseWrittenOnce(type);
    if (keys.length > KEYS_MAX) throw invalid(`more than ${KEYS_MAX} keys in one call`);
    const { wanted, columns } = wantedKeys(type, table, keys, init);
    if (wanted.length === 0) return [];
    /** The places of the keys in ascending order of the keys. */
    const order = wanted
      .map((key, place) => ({ key, place }))
      .sort((a, b) => compareKeys(a.key, b.key));
    if (order.some(({ key }, i) => i > 0 && compareKeys(key, order[i - 1]?.key ?? key) === 0)) {
      throw invalid(`a key of ${type.key} is named twice`);
    }

    const at = timeOf(c);
    let fewest = Number.POSITIVE_INFINITY;
    /** The restarts in a row that found no more rows than the ones before. */
    let idle = 0;
    const attempt = async () => {
      const rows = await lockedByKeys(c, type, columns, wanted);
      const missing = order.filter(({ place }) => rows[place] === undefined);
      if (missing.length < fewest) {
        fewest = missing.length;
        idle = 0;
      } else if (idle === LOCK_RESTARTS_MAX) {
        throw new Error(`a ${type.key} came and went while its key was being locked`);
      } else {
        idle += 1;
      }
      const given = missing.map(({ key }) => key.given);
      if (given.length > 0) {
        const made = await newRows(c, type, given, at);
        const raws = await asSystem(c, type, () => insertAll(c, type, made, at, columns));
        if (raws.length < made.length) throw KEY_TAKEN;
        for (const [i, raw] of raws.entries()) refuseRounded(type, raw, given[i] as StoredValues);
        const saved = raws.map((raw) => insertedRow(c, type, raw));
        // The caller never saw the ids of these rows, so a refusal does not name one.
        await afterRows(c, type, saved, (error) => error);
        for (const [i, { place }] of missing.entries()) rows[place] = raws[i];
      }
      const created = new Set(missing.map(({ place }) => place));
      return rows.map((raw, place) => ({
        row: answer(type, raw as RawRow),
        created: created.has(place),
      }));
    };
    for (;;) {
      const done = await whole(c, attempt).catch((error: unknown) => {
        if (error !== KEY_TAKEN) throw error;
        return null;
      });
      if (done) return done;
    }
  });
}

/**
 * `lockSystemRowsByKey` for one key: its live row, locked, made from `init` when there is none, and
 * `created`, which tells the caller to emit `record.created`. A change that needs several rows by key
 * names them all in one `lockSystemRowsByKey`, never one after another with this function: two
 * changes that do so can wait for each other for ever.
 */
export async function lockSystemRowByKey(
  c: SystemCtx,
  typeId: string,
  key: Record<string, FieldValue>,
  init: Record<string, FieldValue | null>,
): Promise<{ row: RecordRow; created: boolean }> {
  const [locked] = await lockSystemRowsByKey(c, typeId, [key], init);
  if (!locked) throw new Error('no row was locked');
  return locked;
}

/**
 * The rows of any registered table that `where` finds, with every value and in ascending id order.
 * `where` gives, by field id, the stored value its column equals or a list of values it is one of
 * (an empty list finds nothing). At most `limit` rows (default and at most 1,000), without an error
 * when there are more: a caller that wants all of them asks again with `after`, the id of the last
 * row it got, until a page is shorter than the limit.
 *
 * Deleted rows come with `includeDeleted` only, and the answer does not mark them. `forUpdate` locks
 * the rows of the answer until the transaction ends, in id order; lines of a document only after
 * their document (the head of this file). A field in no column, one that holds a list, a comparison
 * with no value, an `after` that is no id, and `forUpdate` on a type whose rows are written once (the
 * app roles hold no `UPDATE` there) are `InvalidChangeError`.
 *
 * It asks no policy: what a person is shown of the rows is for the caller to decide. It writes
 * nothing, so it asks no event of the caller.
 */
export async function readSystemRows(
  c: SystemCtx,
  typeId: string,
  where: Record<string, FieldValue | readonly FieldValue[]>,
  opts: { limit?: number; after?: string; includeDeleted?: boolean; forUpdate?: boolean } = {},
): Promise<RecordRow[]> {
  const type = knownType(c, typeId);
  if (typedTableOf(type) === null) throw invalid(`${type.key} is on no registered table`);
  const { limit = CHILDREN_MAX, after, includeDeleted = false, forUpdate = false } = opts;
  if (!Number.isInteger(limit) || limit < 1 || limit > CHILDREN_MAX) {
    throw invalid(`the limit is a whole number, 1 to ${CHILDREN_MAX}`);
  }
  if (forUpdate) refuseWrittenOnce(type);
  const params: unknown[] = [c.tx.tenantId, type.id, limit];
  const conditions = ['r.tenant_id = $1::uuid', 'r.type_id = $2::uuid'];
  if (!includeDeleted) conditions.push('r.deleted_at is null');
  if (after !== undefined) {
    if (typeof after !== 'string' || !UUID.test(after)) throw invalid('`after` is the id of a row');
    params.push(after);
    conditions.push(`r.id > $${params.length}::uuid`);
  }
  for (const [id, wanted] of Object.entries(where)) {
    conditions.push(columnIs(type, id, wanted, params));
  }
  if (Object.values(where).some((wanted) => Array.isArray(wanted) && wanted.length === 0))
    return [];
  const raws = await c.tx.query<RawRow & Record<string, unknown>>(
    `select ${rowColumns(type)} from ${tableOf(type)} r
      where ${conditions.join(' and ')}
      order by r.id
      limit $3::int${forUpdate ? '\n      for update of r' : ''}`,
    params,
  );
  return raws.map((raw) => answer(type, raw));
}

/**
 * Makes the system rows of the document `parentId` exactly `rows`: a stored row whose key is gone is
 * deleted (softly), a changed one updated, a new one inserted, an equal one not touched. The same
 * rows sent again write nothing and answer `{ changed: false }`. No column holds a key, so `keyOf`
 * reads the one of a stored row. A row says all of itself: a column its `values` leave out is empty;
 * the parent field is set here. A tenant's own field on the type keeps its value unless it is named.
 * For a table whose rows only the system makes, and may change (not `history: false`); the document is
 * locked `for update` first, then all its rows.
 *
 * The caller must emit `record.created`, `record.updated` or `record.deleted` with
 * `{ typeId, id, version }` for each row written, and audit the writes as record writes (the head of
 * this file). Which rows these are it knows from `readChildren` before and after the call.
 */
export async function replaceSystemRows(
  c: SystemCtx,
  typeId: string,
  parentFieldId: string,
  parentId: string,
  rows: { key: string; values: StoredValues }[],
  keyOf: (row: RecordRow) => string,
): Promise<{ changed: boolean }> {
  return alone(c, async () => {
    const { type, table } = typeOn(c, typeId);
    refuseWrittenOnce(type);
    const parent = parentFieldOf(type, table, parentFieldId);
    if (table.rows !== 'system') throw invalid(`the rows of ${type.key} are not the system's`);
    const empty = Object.fromEntries(
      type.fields.filter((f) => isSystemField(type, f)).map((f) => [f.id, null]),
    );
    /** What is left of `rows` once the stored rows took theirs: the rows to insert. */
    const wanted = new Map<string, StoredValues>();
    for (const { key, values } of rows) {
      if (wanted.has(key)) throw invalid(`two rows have the key ${key}`);
      const given = storedForm(type, values);
      if ((given[parent.id] ?? parentId) !== parentId) throw invalid('a row of another document');
      wanted.set(key, { ...empty, ...given, [parent.id]: parentId });
    }
    const document = documentTypeOf(c.schema, table.parent?.table ?? '');
    const found =
      document !== null && typeof parentId === 'string' && UUID.test(parentId)
        ? await lockWithParents(c.tx, document, [parentId])
        : null;
    const status = found?.rows[0]?.doc_status;
    if (document === null || status === undefined) throw new NotFoundError('record not found');

    const at = timeOf(c);
    const gone: RawRow[] = [];
    const updates: { key: string; before: RawRow; changed: StoredValues; patch: StoredValues }[] =
      [];
    for (const raw of await lockedLines(c, type, parent, parentId, null)) {
      const key = keyOf(answer(type, raw));
      const values = wanted.get(key);
      // Of two stored rows with one key the first stays.
      if (values === undefined) {
        gone.push(raw);
        continue;
      }
      wanted.delete(key);
      const changed = changedComputed(raw.vals ?? {}, values);
      if (Object.keys(changed).length === 0) continue;
      const formulas = status === 'draft' ? await formulasOf(c, type, raw, changed, at) : {};
      updates.push({ key, before: raw, changed, patch: { ...changed, ...formulas } });
    }
    const keys = [...wanted.keys()];
    const inserts = await newRows(c, type, [...wanted.values()], at);
    if (gone.length + updates.length + inserts.length === 0) return { changed: false };

    const done = await asSystem(c, type, async () => {
      const removed: RawRow[] = [];
      const deleted = ['deleted_at = coalesce($2::timestamptz, now())'];
      for (const raw of gone) removed.push(await updateRow(c, type, raw, {}, at, deleted));
      const updated: RawRow[] = [];
      for (const u of updates) updated.push(await updateRow(c, type, u.before, u.patch, at));
      return { removed, updated, inserted: await insertAll(c, type, inserts, at) };
    });
    /** A row whose key is read back as another one would be replaced again by every call. */
    const check = (raw: RawRow, key: string, given: StoredValues) => {
      refuseRounded(type, raw, given);
      if (keyOf(answer(type, raw)) !== key) throw invalid(`keyOf does not read the key ${key}`);
    };
    for (const raw of done.removed) {
      await afterRemove(c.tx, type, raw.id, versionOf(c, type, raw, 'delete', {}));
    }
    for (const [i, { key, before, changed, patch }] of updates.entries()) {
      const after = done.updated[i] as RawRow;
      check(after, key, changed);
      await afterRows(c, type, [savedRow(c, type, before, after, patch)]);
    }
    for (const [i, raw] of done.inserted.entries()) {
      const key = keys[i] as string;
      check(raw, key, wanted.get(key) as StoredValues);
      await afterRows(c, type, [insertedRow(c, type, raw)]);
    }
    return { changed: true };
  });
}

/**
 * Takes the next number of the document `row` from the counter of the field with `at: 'post'`
 * (docs/design/part-15.md D8), and answers it with the id of that field. It writes nothing but the
 * counter: the caller gives the value to `writeSystemColumns` in the same transaction. That is what
 * keeps a series without a gap. The counter row stays locked until the transaction ends, so the next
 * posting waits for this one, and a rollback gives the number back; a number that is taken, not
 * written and committed would be lost. The counter comes last in the lock order at the head of this
 * file: a posting has locked the company by then.
 *
 * The number is taken for the document as it is stored: it is locked and read here again, so a row
 * the caller read earlier neither counts by an old date nor takes a second number. A type without
 * such a field, a document that has its number and one the change took a number for already:
 * `InvalidChangeError`. No live document: `NotFoundError`. No company when the pattern counts per
 * company, and no date when it has a period: `ValidationError` `required` at the field; nothing is
 * taken, and no other day stands in. The number is written in the call that posts the document: the
 * system writes refuse one on a row that stays a draft, which could be deleted with it.
 */
export async function takePostingNumber(
  c: SystemCtx,
  typeId: string,
  row: RecordRow,
): Promise<{ fieldId: string; value: string }> {
  const { type } = typeOn(c, typeId);
  const field = type.fields.find(numberedAtPosting);
  if (!field) throw invalid(`${type.key} has no field that is numbered at posting`);
  if (typeof row.id !== 'string' || !UUID.test(row.id)) throw new NotFoundError('record not found');
  const { rows } = await lockWithParents(c.tx, type, [row.id]);
  const [stored] = rows;
  if (!stored) throw new NotFoundError('record not found');
  const values = stored.vals ?? {};
  const lacks = (id: string | undefined): id is string =>
    id !== undefined && (values[id] ?? '') === '';
  if (!lacks(field.id)) throw invalid(`the ${type.key} has a number already`);
  const { perFieldId, dateFieldId, pattern: text } = field.autoNumber ?? {};
  const pattern = parsePattern(text);
  const missing = [
    pattern !== null && lacks(perFieldId) ? perFieldId : null,
    pattern !== null && pattern.period !== 'none' && lacks(dateFieldId) ? dateFieldId : null,
  ].filter((id) => id !== null);
  const required = (ids: string[]) =>
    new ValidationError(ids.map((path) => ({ path, code: 'required' })));
  if (missing.length > 0) throw required(missing);
  // The number of a first call that is not written yet would be lost: a gap.
  const taken = numbered.get(c.tx) ?? new Set();
  if (taken.has(stored.id)) throw invalid(`a number was taken for the ${type.key} in this change`);
  numbered.set(c.tx, taken);
  // Noted before the wait for the counter, or a second call at once (`Promise.all`) takes one too.
  taken.add(stored.id);
  const createdAt = stored.created_at;
  const value = await numberOf(c.tx, type, field, { values, createdAt }).catch((error: unknown) => {
    taken.delete(stored.id);
    throw error instanceof NoEntity ? required([perFieldId ?? '']) : error;
  });
  return { fieldId: field.id, value };
}
