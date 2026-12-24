// The system's own writes on documents (docs/design/part-15.md D7, 4.4; track T15D): what posts,
// prices or pays a document writes the system columns and rows of the typed tables through these
// functions, never with SQL of its own. `insertSystemRows` and `writeSystemColumns` also take a type
// on a table that is no document's but has a system column (`rt_ledger_account`: the install of a
// chart, docs/design/part-18.md L3); the others refuse it. Each works in the transaction it is given and leaves what a
// save of a person leaves: the row with its next version, the stored formulas, the history row, the
// links, the search row, the index entries, the unique keys and the files.
//
// LOCK ORDER, the same for everybody:
//   1. the document (`lockDocument`);
//   2. its lines, all of them at once and in id order (`readChildren` takes them so);
//   3. the legal entity (`for key share`: `assertPeriodOpen`, and the guard when it posts);
//   4. the number counter.
// A change that writes several documents (a credit note and the invoice it credits) locks ALL of
// them first, with `lockDocument` in ascending id order, before any line and before any write: the
// recalculation of a page (`recalcComputed`) holds up to 500 documents in that order. Any other
// order ends in a deadlock (40P01), which nothing retries. So do two changes that write lines of one
// draft and then its header without `lockDocument`: each holds the document `for share` by then.
// The fill of the record index locks a page of lines in id order without their documents, so a
// change that writes several lines calls `readChildren` before it writes the first one; the order
// in which it writes them is then free.
//
// THE CALLER of these functions runs them in the `apply` of its `commitChange`. Nothing here commits,
// opens a transaction, asks a policy, writes an audit row or emits an event. For every row written
// the caller's change must
//   - emit the event of write.ts, `record.created`, `record.updated` or `record.deleted` with
//     `{ typeId, id, version }`, or the stored rollups of other types and the workflows never hear of
//     it;
//   - be audited as the other record writes are (object kind `record`, the detail
//     `{ typeId, version, changes }`), or hidden fields are not cut for a reader of the log;
//   - pass a `ValidationError` that goes to a person through `forCaller` of system-fields.ts: these
//     functions know no person and name a field even when it is hidden from them.
import { type Actor, InvalidChangeError, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  ConflictError,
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
} from '../model/typed-tables.ts';
import { normalizeValue } from '../model/values.ts';
import { fieldSql } from '../sql/field-sql.ts';
import { afterRemove, afterSave, type WriteChanges } from './after-write.ts';
import {
  changedComputed,
  computedPatch,
  computeStored,
  hasStored,
  systemRow,
  txTime,
} from './computed.ts';
import { type LockedRow, lockParents, lockWithParents } from './document-locks.ts';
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

/** The most rows `readChildren` answers. */
const CHILDREN_MAX = 1_000;
/** Rows of one insert: a statement takes at most 65,535 parameters, an invoice about 65. */
const INSERT_ROWS = 500;

const invalid = (message: string): InvalidChangeError => new InvalidChangeError(message);
const answer = (type: RecordTypeDef, raw: RawRow): RecordRow =>
  toRow(type, raw, { values: (v) => v });
const fieldIn = (type: RecordTypeDef, id: string): FieldDef | undefined =>
  type.fields.find((f) => f.id === id);
const isComputed = (field: FieldDef): boolean =>
  field.computed !== undefined && field.computed !== null;

/**
 * The type and its table: a document table, a line table, a table whose rows the system makes, or one
 * with a system column. A type on any other table, and a `json` type, has nothing the system writes.
 */
function typeOn(c: SystemCtx, typeId: string): { type: RecordTypeDef; table: TypedTableDef } {
  const type = c.schema.types.find((t) => t.id === typeId);
  if (!type) throw new NotFoundError('unknown record type');
  const table = typedTableOf(type);
  const written =
    table &&
    (table.document ||
      table.parent ||
      table.rows === 'system' ||
      Object.values(table.columns).some((column) => column.system));
  if (!written) throw invalid(`${type.key} is on no table the system writes`);
  return { type, table };
}

/** The parent field of a line table, which `fieldId` must name. */
function parentFieldOf(type: RecordTypeDef, table: TypedTableDef, fieldId: string): FieldDef {
  const field = table.parent ? fieldOfColumn(type, table.parent.column) : null;
  if (field === null) throw invalid(`${type.key} is on no line table`);
  if (field.id !== fieldId) throw invalid(`${fieldId} is not the parent field of ${type.key}`);
  return field;
}

/**
 * `values` in their stored form, checked as a sent value is: a key that is no field of the type, a
 * computed field, `undefined` and a value of the wrong form are `InvalidChangeError`. The options of
 * a choice are not asked: a tenant may have patched them away, and the table checks its own.
 */
function storedForm(type: RecordTypeDef, values: StoredValues): StoredValues {
  const out: StoredValues = {};
  for (const [id, value] of Object.entries(values)) {
    const field = fieldIn(type, id);
    if (!field) throw invalid(`${type.key} has no field ${id}`);
    if (isComputed(field)) throw invalid(`${type.key}.${field.key} is computed`);
    if (value === undefined) throw invalid(`${type.key}.${field.key} is undefined`);
    const chosen = (Array.isArray(value) ? value : [value]).filter((v) => typeof v === 'string');
    const options = [...new Set(chosen)].map((v) => ({ id: v }));
    const choice = field.type === 'choice' || field.type === 'multiChoice';
    const result = normalizeValue(choice ? { ...field, options } : field, value);
    if (!result.ok) throw invalid(`${type.key}.${field.key}: ${result.code}`);
    out[id] = result.value;
  }
  return out;
}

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
  return dropSystem(type, await computedPatch(c.tx, type, raw.vals ?? {}, computed));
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

/** The steps after the statement of an update: the history row lists `patch`, old and new values. */
async function afterUpdate(
  c: SystemCtx,
  type: RecordTypeDef,
  before: RawRow,
  after: RawRow,
  patch: StoredValues,
): Promise<void> {
  const changes: WriteChanges = {};
  for (const [id, value] of Object.entries(patch)) {
    changes[id] = [before.vals?.[id] ?? null, value];
  }
  const version = versionOf(c, type, after, 'update', changes);
  await afterSave(c.tx, type, after.id, after, changes, version);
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

/** Inserts `rows`, `INSERT_ROWS` in a statement. */
async function insertAll(
  c: SystemCtx,
  type: RecordTypeDef,
  rows: readonly NewRow[],
  at: string | null,
): Promise<RawRow[]> {
  const out: RawRow[] = [];
  for (let from = 0; from < rows.length; from += INSERT_ROWS) {
    const page = rows.slice(from, from + INSERT_ROWS);
    out.push(...(await insertRows(c.tx, type, c.actor.userId, page, at)));
  }
  return out;
}

/** The steps after an insert: every stored value is in the history row, the table's own too. */
async function afterInsert(c: SystemCtx, type: RecordTypeDef, raw: RawRow): Promise<void> {
  const changes: WriteChanges = {};
  for (const [id, value] of Object.entries(raw.vals ?? {})) changes[id] = [null, value];
  await afterSave(c.tx, type, raw.id, raw, changes, versionOf(c, type, raw, 'create', changes));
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
 * can add a line meanwhile. It writes nothing, so it asks no event of the caller.
 */
export async function readChildren(
  c: SystemCtx,
  childTypeId: string,
  parentFieldId: string,
  parentId: string,
  limit: number = CHILDREN_MAX,
): Promise<RecordRow[]> {
  const { type, table } = typeOn(c, childTypeId);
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

/**
 * Writes system columns of one row as the system: the changed `values` (by field id, in stored form,
 * null for none), the stored formulas of a row that is not fixed yet, `version` + 1 and the actor, in
 * one statement and one history row; answers the row as it is then. Nothing changed: nothing is
 * written, and the row comes back with the version it had. No live row: `NotFoundError`. Another
 * version than `expectedVersion`: `ConflictError`. A field of a person, and another document for a
 * system row: `InvalidChangeError`. What the guards refuse (a posted document, a closed period, a
 * number that is taken): `ValidationError`.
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
    const given = storedForm(type, values);
    const filled = type.fields.filter((f) => Object.hasOwn(given, f.id) && !isSystemField(type, f));
    for (const field of filled) {
      if (opts.fillEmpty !== true || neverFilled(table, field)) {
        throw invalid(`the system does not write ${type.key}.${field.key}`);
      }
    }
    if (typeof id !== 'string' || !UUID.test(id)) throw new NotFoundError('record not found');
    const { rows, parents } = await lockWithParents(c.tx, type, [id]);
    const before: LockedRow | undefined = rows[0];
    if (!before) throw new NotFoundError('record not found');
    if (opts.expectedVersion !== undefined && Number(before.version) !== opts.expectedVersion) {
      throw new ConflictError(answer(type, before));
    }
    // The document of a system row is a system column too; another one would be locked too late.
    const parent = table.parent ? fieldOfColumn(type, table.parent.column) : null;
    if (parent && Object.hasOwn(given, parent.id) && given[parent.id] !== before.doc_parent) {
      throw invalid(`a row of ${type.key} stays with its document`);
    }
    const status = table.parent ? parents.get(before.doc_parent ?? '') : before.doc_status;
    for (const field of filled) {
      const was = before.vals?.[field.id] ?? '';
      if (status !== 'draft' || was !== '') {
        throw invalid(`${type.key}.${field.key} is filled on a draft, when it is empty`);
      }
    }
    const changed = changedComputed(before.vals ?? {}, given);
    if (Object.keys(changed).length === 0) return answer(type, before);
    const at = timeOf(c);
    // A document that is not a draft, and a line of one, is fixed with its stored formulas.
    const fixed = (table.document || table.parent) && status !== 'draft';
    const formulas = fixed ? {} : await formulasOf(c, type, before, changed, at);
    const patch = { ...changed, ...formulas };
    const after = await asSystem(c, type, () => updateRow(c, type, before, patch, at));
    refuseRounded(type, after, changed);
    await afterUpdate(c, type, before, after, patch);
    return answer(type, after);
  });
}

/**
 * Inserts rows as the system and answers their ids, in the order of `rows`: rows only the system
 * makes, drafts of a document, lines of a live draft, rows of a table with a system column. `values` are by field id, in stored form; a
 * field without one takes the default of its table. The stored formulas are computed, and each row
 * has its history row. The actor owns the rows.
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
    const raws = await asSystem(c, type, () => insertAll(c, type, made, at));
    for (const [i, raw] of raws.entries()) refuseRounded(type, raw, given[i] as StoredValues);
    for (const raw of raws) await afterInsert(c, type, raw);
    return made.map((row) => row.id);
  });
}

/**
 * Makes the system rows of the document `parentId` exactly `rows`: a stored row whose key is gone is
 * deleted (softly), a changed one updated, a new one inserted, an equal one not touched. The same
 * rows sent again write nothing and answer `{ changed: false }`. No column holds a key, so `keyOf`
 * reads the one of a stored row. A row says all of itself: a column its `values` leave out is empty;
 * the parent field is set here. A tenant's own field on the type keeps its value unless it is named.
 * For a table whose rows only the system makes; the document is locked `for update` first, then all
 * its rows.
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
      await afterUpdate(c, type, before, after, patch);
    }
    for (const [i, raw] of done.inserted.entries()) {
      const key = keys[i] as string;
      check(raw, key, wanted.get(key) as StoredValues);
      await afterInsert(c, type, raw);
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
 * such a field, and a document that has its number: `InvalidChangeError`. No live document:
 * `NotFoundError`. No company when the pattern counts per company, and no date when it has a period:
 * `ValidationError` `required` at the field; nothing is taken, and no other day stands in.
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
  const createdAt = stored.created_at;
  const value = await numberOf(c.tx, type, field, { values, createdAt }).catch((error: unknown) => {
    throw error instanceof NoEntity ? required([perFieldId ?? '']) : error;
  });
  return { fieldId: field.id, value };
}
