// Emptying a record (docs/design/part-12-t12i.md section 4; docs/contracts/records.md §6.18): the
// values of named fields leave every place the record store keeps them in, of a live record and of a
// deleted one, and the old value is written nowhere on the way.
//
// IT ASKS NO PERMISSION. It takes no policy and no user's rights: whoever calls it has asked before
// whether this record may be emptied: `mayErase`, below. So only the files of tools/checks/erase-importers.json may
// import `@erp/records/erase`, and the index of the package does not export it.
//
// What it does not do, so that nobody takes it for done:
// - The copy of the record in the tables that are not in use (a tenant moved to the split tables
//   keeps its old rows, and the other way round) is NOT removed yet: `dropOtherCopy` is called and
//   does nothing until step T12IS05 brings the database function it needs.
// - History and audit rows written before this call keep their values (T12IS05, T12IS06). `erased`
//   names the fields they have to be emptied of.
// - A removed field that had a column of its own in a typed table cannot be told from its id: its
//   column is reached with `goneFields` only, never by naming the field.
// - A calculated field of another record that reads this one, and a field of this record that a job
//   calculates, are brought up to date by that job. The event starts it; who asks for no event
//   (`event: false`) starts it otherwise.
// - After `index: 'later'` the entries of removed fields are left too, and `maintainIndex` never
//   removes such an entry: the later job makes the same call again, without `index`.
// - A calculated field whose EARLIER formula read an erased one is in `erased` when its history or its
//   value of now holds a whole text of it, without regard to case (`onceRead`). Not found is what such
//   a formula derived (an age from a date of birth, a part of a name), a value that is not one text or
//   number (a choice of several, an amount, an address), a text under 3 characters or a number under
//   5, and a text more than 20 texts of a field away from its source.
//
// `erased` is for the caller: it may name fields that are hidden from the user who asked.
//
// `recordsPointingAt` finds the records that hold a person in a relation field, the deleted ones too.
import {
  type Actor,
  type Json,
  type OutboxEvent,
  type TenantReadTx,
  type TenantWriteTx,
  writeAuditEntry,
} from '@erp/db';
import {
  type AccessBranch,
  type AccessRule,
  type FieldChanges,
  type FieldDef,
  type FieldValue,
  type HistoryCause,
  NotFoundError,
  type RecordStoreDeps,
  type RecordTypeDef,
  type SchemaView,
  type Values,
} from '../contract.ts';
import { effectivePolicy } from '../formula/classify.ts';
import { plansOf } from '../formula/plans.ts';
import {
  columnDefOf,
  fieldOfColumn,
  isSystemField,
  typedTableOf,
  withDefaults,
} from '../model/typed-tables.ts';
import { fieldSql } from '../sql/field-sql.ts';
import { writeAccessOrNull } from './access.ts';
import { afterErase } from './after-write.ts';
import { changedComputed, computeStored, systemRow, txTime } from './computed.ts';
import { compileCondition, compileRule, type RowCondition, targetConditions } from './condition.ts';
import { LOCK_RESTARTS_MAX, type LockedRow, lockParents, stateColumns } from './document-locks.ts';
import {
  IDENT,
  indexTableOf,
  ofTenant,
  readAccessOrNull,
  rowColumns,
  type StoreContext,
  tableOf,
  UUID,
} from './get.ts';
import { writeVersion } from './history.ts';
import { sameValue } from './merge.ts';
import { dropSystem, systemWriteSetting } from './system-fields.ts';
import { splitValues } from './write.ts';

/** What stands in a history or audit row in the place of a value that was erased. */
export const ERASED = Object.freeze({ $erased: true as const });
const MARK = [ERASED, ERASED] as unknown as FieldChanges[string];

/**
 * Why a record was emptied, as its history row keeps it: a short word and ids, never a text. Any
 * other member is refused, since nothing empties the cause of a history row afterwards.
 */
export interface EraseCause {
  kind: string;
  typeId?: string;
  recordId?: string;
}

export interface EraseInput {
  typeId: string;
  id: string;
  /** Fields of the type, or ids of fields it no longer has. */
  fieldIds: readonly string[];
  actor: Actor;
  cause: EraseCause;
  /**
   * The values of fields the type no longer has: `all` of them, or those whose text equals one of
   * `equals` (without regard to case, outer blanks and the separators of a phone number).
   */
  goneFields?: 'all' | { equals: readonly string[] };
  /** The search row and the record index are left to a later job (a role that may not write them). */
  index?: 'later';
  event?: false;
}

export interface EraseResult {
  found: boolean;
  /**
   * The fields whose older history and audit rows may hold what was erased: the named ones, whether
   * they held something or not, the stored calculated ones that read them or hold a text of them in
   * their history, and the removed ones.
   */
  erased: string[];
  /** The files the record let go; the caller removes their bytes. */
  files: string[];
  /** For the caller's `commitChange`, which alone writes the change log. */
  events: OutboxEvent[];
  /** The record is a posted or reversed document, or a line of one: nothing was changed. */
  refused?: 'posted_document';
}

/**
 * The place of step T12IS05: removes the copy of a record in the tables that are not in use. EMPTY
 * until then, so such a copy still holds what was erased.
 */
export const otherCopy = {
  async dropOtherCopy(_tx: TenantWriteTx, _typeId: string, _id: string): Promise<void> {},
};

type Held = Record<string, unknown>;
type Row = LockedRow & {
  live: boolean;
  /** The JSON columns of the row, by name. */
  kept: Record<string, Held | null>;
  /** The columns of its typed table that no field of the type names, by name. */
  loose: Held;
};

const CAUSE_MEMBERS = ['kind', 'typeId', 'recordId'];
const CAUSE = /^[a-z][a-z0-9_.-]{0,63}$/;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const filled = (v: unknown): boolean => v !== null && v !== undefined;
const quoted = (column: string): string => {
  if (!IDENT.test(column)) throw new Error('a table names no valid column');
  return `"${column}"`;
};

/** The type and the checked ids of a call; an error names no value. */
function checked(
  schema: SchemaView,
  input: { typeId: string; id: string; fieldIds: readonly string[] },
): { type: RecordTypeDef; fieldIds: string[] } {
  const type = schema.types.find((t) => t.id === input?.typeId);
  if (!type) throw new NotFoundError('unknown record type');
  if (!isUuid(input.id)) throw new TypeError('erase: the record id is not a lower-case UUID');
  if (!Array.isArray(input.fieldIds) || !input.fieldIds.every(isUuid)) {
    throw new TypeError('erase: a field id is not a lower-case UUID');
  }
  return { type, fieldIds: [...new Set(input.fieldIds as string[])] };
}

/** The columns of the type's typed table: whether each may be empty. Empty for a `json` type. */
async function columnsOf(
  tx: Pick<TenantReadTx, 'query'>,
  type: RecordTypeDef,
): Promise<Map<string, boolean>> {
  if (typedTableOf(type) === null) return new Map();
  const rows = await tx.query<{ name: string; empty: boolean }>(
    `select attname::text as name, not attnotnull as empty from pg_attribute
      where attrelid = $1::regclass and attnum > 0 and not attisdropped`,
    [tableOf(type)],
  );
  return new Map(rows.map((r) => [r.name, r.empty]));
}

/** What the named fields come to on this type. */
interface Named {
  /** Fields of the type that are emptied. */
  fields: FieldDef[];
  /** What is in each of them afterwards: nothing, or the default of a column that is never empty. */
  emptied: Record<string, FieldValue | null>;
  /** Named ids the type has no field for. */
  gone: string[];
  /** What a calculated field may have read of it: the emptied fields and the named calculated ones. */
  read: string[];
}

/**
 * The named fields without those that stay as they are: a number the store gave, the document of a
 * line, a column that is never empty and has no default to fall back on (the state of a document),
 * and a calculated field, which follows what it reads.
 */
function namedOf(
  type: RecordTypeDef,
  columns: ReadonlyMap<string, boolean>,
  fieldIds: readonly string[],
): Named {
  const byId = new Map(type.fields.map((f) => [f.id, f]));
  const parent = typedTableOf(type)?.parent?.column;
  const stays = (f: FieldDef): boolean =>
    f.autoNumber !== undefined ||
    f.computed !== undefined ||
    (type.storage === 'table' &&
      f.column !== undefined &&
      (f.column === parent ||
        (columns.get(f.column) === false && columnDefOf(type, f)?.default === undefined)));
  const fields = fieldIds.flatMap((id) => byId.get(id) ?? []).filter((f) => !stays(f));
  return {
    fields,
    emptied: withDefaults(type, Object.fromEntries(fields.map((f) => [f.id, null]))),
    gone: fieldIds.filter((id) => !byId.has(id)),
    read: [
      ...fields.map((f) => f.id),
      ...fieldIds.filter((id) => byId.get(id)?.computed !== undefined),
    ],
  };
}

/** The columns of the typed table that no field names and that may hold something of a removed one. */
function looseColumns(type: RecordTypeDef, columns: ReadonlyMap<string, boolean>): string[] {
  const own = Object.entries(typedTableOf(type)?.columns ?? {});
  return own
    .filter(([column, def]) => {
      if (fieldOfColumn(type, column) !== null) return false;
      return columns.get(column) === true || def.default !== undefined;
    })
    .flatMap(([column, def]) => (def.kind === 'money' ? [column, `${column}_currency`] : [column]));
}

/** What a select of a `Row` reads over the alias `r`, with every value wherever it lies. */
function wholeRow(type: RecordTypeDef, jsonColumns: string[], loose: string[]): string {
  const pairs = (names: string[]) =>
    names.map((c) => `'${c}', to_jsonb(r.${quoted(c)})`).join(', ');
  return `${rowColumns(type)}${stateColumns(type)}, r.deleted_at is null as live,
    jsonb_build_object(${pairs(jsonColumns)}) as kept, jsonb_build_object(${pairs(loose)}) as loose`;
}

const jsonColumnsOf = (type: RecordTypeDef, split: boolean): string[] => {
  if (type.storage === 'table') return ['extra'];
  return split ? ['data', 'data_long'] : ['data'];
};

/** The ids that hold something in a JSON column of the row, whatever the type says of them. */
function keysIn(row: Row): Set<string> {
  const out = new Set<string>();
  for (const column of Object.values(row.kept)) {
    for (const [key, value] of Object.entries(column ?? {})) if (filled(value)) out.add(key);
  }
  return out;
}

/** True when a field that is to hold `empty` holds something else, in its own place or in another. */
const holds = (row: Row, keys: ReadonlySet<string>, id: string, empty: unknown): boolean =>
  keys.has(id) || !sameValue(row.vals?.[id] ?? null, empty);

/** What two texts are compared as: a phone number without its separators, the rest without case. */
function plain(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).normalize('NFC').trim().toLowerCase();
  const phone = text.replace(/[\s().-]/g, '');
  return /^\+?\d{5,}$/.test(phone) ? phone : text;
}

const SAVEPOINT = 'erp_erase_lock';

/**
 * The row, locked as an update locks it, a deleted one too. Of a line its document is locked first
 * (document-locks.ts says why); a line that moved meanwhile gives its lock back and is found again.
 */
async function lockedRow(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  select: string,
): Promise<{ row: Row; fixed: boolean } | null> {
  const where = 'r.type_id = $1::uuid and r.id = $2::uuid and r.tenant_id = $3::uuid';
  const params = [type.id, id, tx.tenantId];
  const lock = async (): Promise<Row | undefined> =>
    (
      await tx.query<Row & Record<string, unknown>>(
        `select ${select} from ${tableOf(type)} r where ${where} for update of r`,
        params,
      )
    )[0];
  const parent = typedTableOf(type)?.parent;
  if (!parent) {
    const row = await lock();
    return row ? { row, fixed: row.doc_status !== undefined && row.doc_status !== 'draft' } : null;
  }
  await tx.query(`savepoint ${SAVEPOINT}`);
  for (let restarts = 0; ; restarts += 1) {
    const [found] = await tx.query<{ parent: string | null }>(
      `select r.${quoted(parent.column)}::text as parent from ${tableOf(type)} r where ${where}`,
      params,
    );
    const document = found?.parent ?? null;
    const states = await lockParents(tx, type, document === null ? [] : [document]);
    const row = found ? await lock() : undefined;
    if (!row || (row.doc_parent ?? null) === document) {
      await tx.query(`release savepoint ${SAVEPOINT}`);
      // A line without a document that is known to be a draft is left alone.
      return row ? { row, fixed: states.get(document ?? '') !== 'draft' } : null;
    }
    if (restarts === LOCK_RESTARTS_MAX) {
      throw new Error(`a row of ${type.key} moved between documents while it was being locked`);
    }
    await tx.query(`rollback to savepoint ${SAVEPOINT}`);
  }
}

/** What fields the type no longer has are emptied, and what is known of them. */
interface Gone {
  /** Keys of the JSON columns. */
  keys: string[];
  /** Columns no field names. */
  columns: string[];
  /** Ids for the answer: those of `keys`, and those the record's side tables or history name. */
  ids: string[];
  /** Those of `ids` that held a value looked for before and hold another one now, which stays. */
  stays: string[];
}

async function goneOf(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  row: Row,
  named: readonly string[],
  which: EraseInput['goneFields'],
): Promise<Gone> {
  const known = type.fields.map((f) => f.id);
  const keys = new Set(named);
  if (which === undefined) {
    return { keys: [...keys], columns: [], ids: [...keys], stays: [] };
  }
  const wanted =
    which === 'all' ? null : new Set(which.equals.map(plain).filter((k) => k !== null && k !== ''));
  const goes = (value: unknown): boolean =>
    wanted === null ? filled(value) : wanted.has(plain(value) ?? '');
  for (const column of Object.values(row.kept)) {
    for (const [key, value] of Object.entries(column ?? {})) {
      if (!known.includes(key) && goes(value)) keys.add(key);
    }
  }
  const defs = typedTableOf(type)?.columns ?? {};
  const columns = Object.entries(row.loose)
    .filter(([column, value]) => goes(value) && !sameValue(value, defs[column]?.default ?? null))
    .map(([column]) => column);
  const at = [tx.tenantId, type.id, row.id, known];
  const own = `tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`;
  const ids = new Set(keys);
  // A field that had its own column is known by its index entry or its history only.
  const entries = await tx.query<{ id: string; text: string | null }>(
    `select field_id::text as id, v_text as text from ${indexTableOf()}
      where ${own} and field_id <> all($4::uuid[])`,
    at,
  );
  for (const e of entries) if (wanted === null || goes(e.text)) ids.add(e.id);
  const past = await tx.query<{ id: string; change: unknown }>(
    `select ${wanted === null ? 'distinct c.key as id, null::jsonb' : 'c.key as id, c.value'} as change
       from tenant.record_versions v, jsonb_each(v.changes) c
      where v.${own.replaceAll(' and ', ' and v.')} and c.key <> all($4::text[])
      ${wanted === null ? '' : 'order by v.version'}`,
    at,
  );
  const current = new Set(ids);
  const newest = new Map<string, unknown>();
  for (const { id, change } of past) {
    const values = Array.isArray(change) ? change : [];
    if (wanted === null || values.some(goes)) ids.add(id);
    newest.set(id, values[1]);
  }
  // Named by its history alone: what it was given last is there still, unless that is looked for too.
  const stays = [...ids].filter((id) => {
    const last = newest.get(id);
    return !current.has(id) && filled(last) && !goes(last);
  });
  if (wanted === null) {
    const rest = await tx.query<{ id: string }>(
      `select field_id::text as id from tenant.record_unique_keys
        where ${own} and field_id <> all($4::uuid[])
       union
       select field_id::text from tenant.record_links
        where tenant_id = $1::uuid and from_type_id = $2::uuid and from_record_id = $3::uuid
          and field_id <> all($4::uuid[])
       union
       select field_id::text from tenant.file_objects
        where ${own} and field_id <> all($4::uuid[]) and deleted_at is null`,
      at,
    );
    for (const r of rest) ids.add(r.id);
  }
  return { keys: [...keys], columns, ids: [...ids].filter(isUuid).sort(), stays };
}

/** The stored calculated fields of the type that read a named one, and how each is brought in line. */
interface Readers {
  /** Calculated with the save: calculated again here. */
  save: string[];
  /** Calculated by a job: emptied here, filled by the job. */
  job: string[];
  /**
   * Not stored as the schema stands (calculated when read, or a formula that does not hold): a value
   * left from before is removed.
   */
  other: string[];
}

/**
 * The calculated fields that read one of `ids`, directly, through another one or through a relation:
 * those that `effectivePolicy` would hide from somebody who may not see `ids`. One that cannot be
 * read counts as a reader.
 */
function readersOf(schema: SchemaView, type: RecordTypeDef, ids: readonly string[]): Readers {
  const rule: AccessRule = { allow: true };
  const all = { read: rule, create: rule, update: rule, delete: rule, readonly: [] };
  const policy = effectivePolicy({ types: {}, all: { ...all, hidden: [...ids] } }, schema);
  const reads = new Set(policy.all?.hidden);
  const plans = plansOf(schema).types.get(type.id)?.computed;
  const out: Readers = { save: [], job: [], other: [] };
  for (const field of type.fields) {
    if (field.computed === undefined) continue;
    const mode = plans?.get(field.id)?.mode;
    if (mode !== undefined && !reads.has(field.id)) continue;
    out[mode === 'save' || mode === 'job' ? mode : 'other'].push(field.id);
  }
  return out;
}

/** Those of `ids` that the history of the record names. */
async function everStored(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx.query<{ id: string }>(
    `select f.id from unnest($4::text[]) as f(id)
      where exists (select 1 from tenant.record_versions v
                     where v.tenant_id = $1::uuid and v.type_id = $2::uuid and v.record_id = $3::uuid
                       and v.changes ? f.id)`,
    [tx.tenantId, type.id, id, ids],
  );
  return rows.map((r) => r.id);
}

/** The shortest text, and the shortest number, that `onceRead` looks for: a shorter one is anywhere. */
const TOLD_TEXT_MIN = 3;
const TOLD_NUMBER_MIN = 5;
/** The latest texts of each field that `onceRead` compares; the history rows it reads at once. */
const TOLD_LAST = 20;
const HISTORY_PAGE = 500;

/** What a value of the history is compared as; null for one that is not compared. */
function toldText(value: unknown, short: boolean): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).toLowerCase();
  const least = typeof value === 'number' ? TOLD_NUMBER_MIN : TOLD_TEXT_MIN;
  return text !== '' && (short || text.length >= least) ? text : null;
}

/**
 * Those of the calculated fields `others`, which do not read `ids` now, whose history or value of now
 * (`values`) holds a text that one of `ids` has or had: an earlier formula read it. `now` are those
 * whose value of now does; a job writes no history. The history is read once, in its order,
 * and each new text is compared with the `TOLD_LAST` latest of each field on the other side: a
 * calculated text and what it was made of stand close together, and every pair of some thousand
 * versions would take longer than a transaction may.
 */
async function onceRead(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  id: string,
  ids: readonly string[],
  others: readonly string[],
  values: Values,
): Promise<{ ever: string[]; now: string[] }> {
  if (ids.length === 0 || others.length === 0) return { ever: [], now: [] };
  const found = new Set<string>();
  const latest = new Map([...ids, ...others].map((f) => [f, new Set<string>()]));
  const calculated = new Set(others);
  /** Takes up a text of `field` unless it is among the latest: then it was compared already. */
  const take = (field: string, text: string): void => {
    const own = latest.get(field) as Set<string>;
    if (own.has(text)) return;
    own.add(text);
    if (own.size > TOLD_LAST) own.delete(own.values().next().value as string);
    if (calculated.has(field)) {
      const holds = (told: string) => text.includes(told);
      if (ids.some((f) => [...(latest.get(f) ?? [])].some(holds))) found.add(field);
      return;
    }
    for (const other of others) {
      if (found.has(other)) continue;
      if ([...(latest.get(other) ?? [])].some((held) => held.includes(text))) found.add(other);
    }
  };
  for (let after = 0; ; ) {
    const rows = await tx.query<{ version: number; changes: Record<string, unknown> }>(
      `select v.version, (select jsonb_object_agg(c.key, c.value) from jsonb_each(v.changes) c
                           where c.key = any($4::text[])) as changes
         from tenant.record_versions v
        where v.tenant_id = $1::uuid and v.type_id = $2::uuid and v.record_id = $3::uuid
          and v.version > $5::int and v.changes ?| $4::text[]
        order by v.version
        limit ${HISTORY_PAGE}`,
      [tx.tenantId, type.id, id, [...latest.keys()], after],
    );
    for (const { changes } of rows) {
      for (const [field, change] of Object.entries(changes)) {
        if (!Array.isArray(change)) continue;
        for (const value of change) {
          const text = toldText(value, calculated.has(field));
          if (text !== null) take(field, text);
        }
      }
    }
    if (rows.length < HISTORY_PAGE) break;
    after = Number(rows.at(-1)?.version);
  }
  const textOf = (field: string) => toldText(values[field], calculated.has(field));
  for (const field of ids) {
    const text = textOf(field);
    if (text !== null) take(field, text);
  }
  const told = ids.flatMap((f) => [...(latest.get(f) ?? [])]);
  const now = others.filter((f) => told.some((text) => textOf(f)?.includes(text)));
  return { ever: [...new Set([...found, ...now])], now };
}

/** Writes the emptied row: `patch` by field, without the JSON keys `keys` and the loose `columns`. */
async function writeRow(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  row: Row,
  patch: Record<string, FieldValue | null>,
  gone: Gone,
  userId: string | null,
): Promise<Row> {
  const split = tx.storage.records === 'split';
  const { cols, json, long, jsonColumn } = splitValues(type, patch, split);
  const params: unknown[] = [type.id, row.id, tx.tenantId, Number(row.version), userId];
  const mark = (value: unknown, cast: string): string => `$${params.push(value)}::${cast}`;
  const sets = ['updated_at = now()', 'updated_by = $5::uuid', 'version = r.version + 1'];
  for (const c of cols) sets.push(`${quoted(c.column)} = ${mark(c.value, c.cast)}`);
  const defs = typedTableOf(type)?.columns ?? {};
  for (const column of gone.columns) {
    const empty = defs[column]?.default;
    sets.push(`${quoted(column)} = ${empty === undefined ? 'null' : mark(empty, 'text')}`);
  }
  // A key goes from every JSON column: a long text saved before the split still lies in `data`, and
  // what a field held before it had a column of its own still lies in `extra`.
  const keys = mark([...Object.keys(patch), ...gone.keys], 'text[]');
  for (const column of jsonColumnsOf(type, split)) {
    const values = Object.entries(column === jsonColumn ? json : long).filter(([, v]) => filled(v));
    const added = mark(JSON.stringify(Object.fromEntries(values)), 'jsonb');
    sets.push(`${column} = (r.${column} - ${keys}) || ${added}`);
  }
  // A system column of a draft changes with the setting only (system-fields.ts).
  const system =
    type.fields.some((f) => f.id in patch && isSystemField(type, f)) ||
    gone.columns.some((c) => defs[c]?.system === true || defs[c]?.operational === true);
  if (system) await systemWriteSetting(tx, true);
  const [raw] = await tx.query<Row & Record<string, unknown>>(
    `update ${tableOf(type)} as r set ${sets.join(', ')}
      where r.type_id = $1::uuid and r.id = $2::uuid and r.tenant_id = $3::uuid
        and r.version = $4::int
      returning ${rowColumns(type)}`,
    params,
  );
  if (system) await systemWriteSetting(tx, false);
  if (!raw) throw new Error('erase: the locked record was not written');
  return raw;
}

/** The error of a refused value, without what PostgreSQL says of it: the value, or the failing row. */
function withoutValues(error: unknown): unknown {
  const e = error as { code?: unknown; constraint_name?: unknown } | null;
  if (typeof e?.code !== 'string' || !/^2[23][0-9A-Z]{3}$/.test(e.code)) return error;
  const by = typeof e.constraint_name === 'string' ? `, ${e.constraint_name}` : '';
  return Object.assign(
    new Error(`erase: the database refused the emptied record (${e.code}${by})`),
    {
      code: e.code,
    },
  );
}

/**
 * Empties the named fields of the record `id` of `typeId`, live or deleted, inside the caller's
 * write transaction: in its row, and its link rows, unique keys, search row, index entries and
 * files. Required, read-only and locked fields too; not a number the store gave, the document of a
 * line, or a column that is never empty and has no default. Stored calculated fields that read one
 * are calculated again or, when a job calculates them, emptied. The version rises, and one history
 * row and one audit row (`record.update`, beside the one of the caller's own change) name the fields
 * with `ERASED` in the place of both values.
 *
 * A record that holds none of it gets no version, no row and no event, and the answer names the
 * fields all the same. `found: false` when the tenant has no such record. The caller hands `events`
 * to its `commitChange`. Every statement is bound to the tenant of `tx`.
 */
export async function eraseRecordValues(
  tx: TenantWriteTx,
  schema: SchemaView,
  input: EraseInput,
): Promise<EraseResult> {
  const { type, fieldIds } = checked(schema, input);
  const { cause } = input;
  if (
    typeof cause?.kind !== 'string' ||
    !CAUSE.test(cause.kind) ||
    !Object.keys(cause).every((member) => CAUSE_MEMBERS.includes(member)) ||
    ![cause.typeId, cause.recordId].every((id) => id === undefined || isUuid(id))
  ) {
    throw new TypeError('erase: the cause is a short word with ids');
  }
  try {
    return await erase(tx, schema, type, fieldIds, input);
  } catch (error) {
    throw withoutValues(error);
  }
}

async function erase(
  tx: TenantWriteTx,
  schema: SchemaView,
  type: RecordTypeDef,
  fieldIds: readonly string[],
  input: EraseInput,
): Promise<EraseResult> {
  const { id, actor } = input;
  const columns = await columnsOf(tx, type);
  const named = namedOf(type, columns, fieldIds);
  const split = tx.storage.records === 'split';
  const select = wholeRow(type, jsonColumnsOf(type, split), looseColumns(type, columns));
  const locked = await lockedRow(tx, type, id, select);
  const nothing: EraseResult = { found: locked !== null, erased: [], files: [], events: [] };
  if (locked === null) return nothing;
  if (locked.fixed) return { ...nothing, refused: 'posted_document' };
  const { row } = locked;

  const stored: Values = row.vals ?? {};
  const keys = keysIn(row);
  const gone = await goneOf(tx, type, row, named.gone, input.goneFields);
  const readers = readersOf(schema, type, [...named.read, ...gone.ids]);
  const readsNow = new Set([...readers.save, ...readers.job, ...readers.other]);
  const others = type.fields.filter((f) => f.computed !== undefined && !readsNow.has(f.id));
  const once = await onceRead(
    tx,
    type,
    id,
    [...named.read, ...gone.ids],
    others.map((f) => f.id),
    stored,
  );
  // What a job calculated by an earlier formula and has not filled again (of a deleted record it never
  // will), also where the formula of now is worked out on reading. What the save calculates is in
  // `stale`, when it is old.
  const plans = plansOf(schema).types.get(type.id)?.computed;
  const unfilled = once.now.filter((f) => plans?.get(f)?.mode !== 'save');
  const left = [...readers.other.filter((f) => holds(row, keys, f, null)), ...unfilled];
  const past = await everStored(tx, type, id, readers.other);

  // What the row is to hold: nothing in the named fields, and the calculated ones without them. What a
  // job calculated goes with them, but is no reason of its own to change a live record: the job filled
  // it again from what is there now. Of a deleted record no job does.
  const system = { schema, now: () => new Date(), actor: { userId: actor.userId } };
  const empty = (ids: readonly string[]) => Object.fromEntries(ids.map((f) => [f, null]));
  const asked = { ...named.emptied, ...empty(left), ...(row.live ? {} : empty(readers.job)) };
  const cleared = { ...asked, ...empty(readers.job) };
  const computed = (patch: typeof cleared, at: string, by: string | null, version: number) => {
    const next = { ...systemRow(type, row, patch, at), updatedBy: by, version };
    const values = computeStored(system, type, next, { system: true });
    return dropSystem(type, changedComputed(stored, values));
  };
  // With the row's own version and time: what differs then follows from the emptied fields, or is old
  // text of an earlier formula, which may have read anything.
  const own = Number(row.version);
  const stale = Object.keys(computed(asked, row.updated_at, row.updated_by, own));
  const changed =
    named.fields.some((f) => holds(row, keys, f.id, named.emptied[f.id] ?? null)) ||
    gone.columns.length > 0 ||
    gone.keys.some((key) => keys.has(key)) ||
    left.length > 0 ||
    stale.length > 0 ||
    (!row.live && readers.job.some((f) => holds(row, keys, f, null)));

  const calculated = new Set([...readers.save, ...readers.job, ...left, ...past, ...stale]);
  const erased = [
    ...new Set([...named.fields.map((f) => f.id), ...calculated, ...once.ever, ...gone.ids]),
  ];
  // Named for their history alone: what they hold now is not of it and stays, everywhere.
  const kept = new Set([...once.ever.filter((f) => !calculated.has(f)), ...gone.stays]);
  const emptied = erased.filter((f) => !kept.has(f));

  let values = stored;
  const events: OutboxEvent[] = [];
  if (changed) {
    const version = own + 1;
    const fresh = computed(cleared, await txTime(tx), actor.userId, version);
    const raw = await writeRow(tx, type, row, { ...cleared, ...fresh }, gone, actor.userId);
    values = raw.vals ?? {};
    const changes: FieldChanges = {};
    for (const [f, value] of Object.entries(fresh)) changes[f] = [stored[f] ?? null, value];
    for (const f of emptied) if (!gone.ids.includes(f) || keys.has(f)) changes[f] = MARK;
    await writeVersion(tx, {
      typeId: type.id,
      recordId: id,
      version,
      action: 'update',
      changes,
      // `history` shows no cause it does not know.
      cause: input.cause as unknown as HistoryCause,
      actorUserId: actor.userId,
      actorStaffId: actor.staffId,
    });
    await writeAuditEntry(tx, {
      actor,
      action: 'record.update',
      object: { kind: 'record', id },
      detail: { typeId: type.id, version, changes } as unknown as Json,
    });
    if (input.event !== false) {
      const payload = { typeId: type.id, id, version, erased: true };
      events.push({ topic: 'record.updated', payload });
    }
  }
  const files = await afterErase(tx, type, id, {
    fields: {
      ids: emptied,
      known: input.goneFields === 'all' ? type.fields.map((f) => f.id) : null,
    },
    values: row.live ? values : null,
    index: input.index !== 'later',
  });
  await otherCopy.dropOtherCopy(tx, type.id, id);
  return { found: true, erased, files, events };
}

/**
 * Those of `fieldIds` that still hold something in the row of the record, live or deleted, after an
 * erasure: a field of the type with a value other than the default of a column that is never empty,
 * and a removed field whose value still lies in a JSON column of the row (one that had a column of its
 * own cannot be told from its id). Never named are the fields an erasure
 * leaves as they are (`eraseRecordValues`), calculated ones among them. None for a record the tenant
 * does not have.
 */
export async function anyValue(
  tx: TenantReadTx,
  schema: SchemaView,
  input: { typeId: string; id: string; fieldIds: readonly string[] },
): Promise<string[]> {
  const { type, fieldIds } = checked(schema, input);
  const columns = await columnsOf(tx, type);
  const named = namedOf(type, columns, fieldIds);
  const select = wholeRow(type, jsonColumnsOf(type, tx.storage.records === 'split'), []);
  const [row] = await tx.query<Row & Record<string, unknown>>(
    `select ${select} from ${tableOf(type)} r
      where r.type_id = $1::uuid and r.id = $2::uuid and r.tenant_id = $3::uuid`,
    [type.id, input.id, tx.tenantId],
  );
  if (!row) return [];
  const keys = keysIn(row);
  const held = named.fields.filter((f) => holds(row, keys, f.id, named.emptied[f.id] ?? null));
  const all = new Set([...held.map((f) => f.id), ...named.gone.filter((g) => keys.has(g))]);
  return fieldIds.filter((f) => all.has(f));
}

// ---------- who may erase a record ----------

/**
 * A link-rule branch through a `multiReference` field for a deleted row; null when it holds on none.
 * The same question as `compileBranch` (condition.ts) asks of `record_links`, asked of the value in
 * the row: a deletion takes the link rows away and leaves the value.
 */
function branchByValue(
  ctx: StoreContext,
  type: RecordTypeDef,
  branch: AccessBranch,
): RowCondition | null {
  const field = type.fields.find((f) => f.id === branch.field);
  const target = ctx.schema.types.find((t) => t.id === field?.targetTypeId);
  const asked = target ? targetConditions(ctx, target, branch.action ?? 'read') : null;
  const own = branch.when === undefined ? null : compileCondition(ctx, type, branch.when);
  if (!field || !target || asked === null || (branch.when !== undefined && own === null)) {
    return null;
  }
  const value = fieldSql(type, field.id).sql;
  return (params) => {
    const reads = [
      `r.tenant_id = $${params.push(ctx.db.tenantId)}::uuid`,
      `r.type_id = $${params.push(target.id)}::uuid`,
      'r.deleted_at is null',
      ...asked.map((condition) => condition(params)),
    ];
    const link = `exists (
      select 1 from jsonb_array_elements_text(
               case when jsonb_typeof(${value}) = 'array' then ${value} else '[]' end) as e(id)
       where case when e.id ~ '${UUID.source}' then e.id::uuid end
             in (select r.id from ${tableOf(target)} r where ${reads.join(' and ')}))`;
    return own ? `(${own(params)} and ${link})` : link;
  };
}

/** A rule of the policy for a deleted row; null when it holds on every row. */
function ruleOnDeleted(
  ctx: StoreContext,
  type: RecordTypeDef,
  rule: AccessRule,
): RowCondition | null {
  const lists = new Set(type.fields.filter((f) => f.type === 'multiReference').map((f) => f.id));
  const byList = (rule.via ?? []).filter((b) => lists.has(b.field));
  const rest = rule.via ? { ...rule, via: rule.via.filter((b) => !lists.has(b.field)) } : rule;
  const compiled = compileRule(ctx, type, rest);
  if (compiled === null) return () => 'false';
  const { condition } = compiled;
  if (condition === null) return null;
  const parts = [condition, ...byList.flatMap((b) => branchByValue(ctx, type, b) ?? [])];
  return (params) => `(${parts.map((part) => part(params)).join(' or ')})`;
}

/**
 * Whether the caller of `deps` may have the record `id` of `typeId` emptied: they may read it and
 * update it by the rules of the type, whether it is live or deleted. On a live record it is the
 * answer of `mayWrite(deps, typeId, id, 'update')`; on a deleted one the same rules are asked of the
 * values the row still has. `false` for an unknown type, a record that does not exist, one of another
 * tenant and one the caller may not read: nothing tells these apart.
 *
 * It answers the right alone. That a posted document is not emptied, and which fields the caller may
 * not write, is asked elsewhere. Writes nothing.
 */
export async function mayErase(
  deps: Pick<RecordStoreDeps, 'db' | 'schema' | 'policy' | 'actor' | 'now' | 'actorOrgUnitId'>,
  typeId: string,
  id: string,
): Promise<boolean> {
  const ctx: StoreContext = { ...deps, now: deps.now ?? (() => new Date()) };
  const type = ctx.schema.types.find((t) => t.id === typeId);
  if (!type || !isUuid(id)) return false;
  const read = readAccessOrNull(ctx, type);
  const update = writeAccessOrNull(ctx, type, 'update');
  const rules = ctx.policy.types[type.id] ?? ctx.policy.all;
  if (!read || !update || !rules) return false;
  return ctx.db.read(async (tx) => {
    const found = async (
      state: 'null' | 'not null',
      conditions: (params: unknown[]) => string[],
    ): Promise<boolean> => {
      const params: unknown[] = [type.id, id];
      const where = [
        'r.type_id = $1::uuid',
        'r.id = $2::uuid',
        `r.deleted_at is ${state}`,
        ofTenant(tx, params),
        ...conditions(params),
      ];
      const rows = await tx.query(
        `select 1 from ${tableOf(type)} r where ${where.join(' and ')}`,
        params,
      );
      return rows.length > 0;
    };
    const live = await found('null', (params) => [
      ...read.conditions(params),
      ...(update.condition ? [update.condition(params)] : []),
    ]);
    if (live) return true;
    return found('not null', (params) =>
      [rules.read, rules.update].flatMap((rule) => {
        const condition = ruleOnDeleted(ctx, type, rule);
        return condition ? [condition(params)] : [];
      }),
    );
  });
}

// ---------- who points at a record ----------

/** The most rows one page of `recordsPointingAt` reads. */
export const POINTING_LIMIT_MAX = 10_000;

export interface PointingInput {
  /** The type of the records that are looked for. */
  typeId: string;
  /** A `reference` or `multiReference` field of it. */
  viaFieldId: string;
  /** The records it may point at. */
  ids: readonly string[];
  /** The `next` of the page before. */
  after?: string | null;
  /** The rows this page reads, 1 to `POINTING_LIMIT_MAX`; not the records it finds. */
  limit: number;
}

/**
 * One page of the records of a type, live and deleted, whose relation field holds one of `ids`, by
 * the value in the row: a deletion empties `record_links` and leaves the value. `next` is null when
 * the last row was read; until then a page may find nothing and still have one.
 *
 * It walks the table of the type in the order of the ids, by its primary key, which is the one index
 * that has the deleted rows too. `limit` therefore counts every row of the tenant in that table, also
 * those of other types, and bounds what a page costs. Each row is read once: `next` only rises. A row
 * that gets its value, or is made with an id below `next`, while the walk is under way is not in it;
 * whoever must have those too walks again.
 *
 * A value left in `extra` from before the field had a column of its own counts as well. The answer
 * asks no permission: it is for the caller alone.
 */
export async function recordsPointingAt(
  tx: TenantReadTx,
  schema: SchemaView,
  input: PointingInput,
): Promise<{ ids: string[]; next: string | null }> {
  const type = schema.types.find((t) => t.id === input?.typeId);
  if (!type) throw new NotFoundError('unknown record type');
  const field = type.fields.find((f) => f.id === input.viaFieldId);
  if (!field || !isUuid(field.id) || !['reference', 'multiReference'].includes(field.type)) {
    throw new TypeError('pointing: the field is no relation field of the type');
  }
  const after = input.after ?? null;
  if (!Array.isArray(input.ids) || !input.ids.every(isUuid) || (after !== null && !isUuid(after))) {
    throw new TypeError('pointing: a record id is not a lower-case UUID');
  }
  const { limit } = input;
  if (!Number.isInteger(limit) || limit < 1 || limit > POINTING_LIMIT_MAX) {
    throw new TypeError(
      `pointing: the limit is not a whole number from 1 to ${POINTING_LIMIT_MAX}`,
    );
  }
  if (input.ids.length === 0) return { ids: [], next: null };
  const params: unknown[] = [tx.tenantId, type.id, limit, input.ids];
  // `?|` finds an id that is the value and one that is in a list.
  const json = `r.${type.storage === 'table' ? 'extra' : 'data'} -> '${field.id}' ?| $4::text[]`;
  const own = type.storage === 'table' && field.column ? `r.${quoted(field.column)}` : null;
  const column =
    own &&
    (field.type === 'reference' ? `${own} = any($4::text[]::uuid[])` : `${own} ?| $4::text[]`);
  const holds = column ? `(coalesce(${column}, false) or coalesce(${json}, false))` : json;
  const from = after === null ? '' : `and r.id > $${params.push(after)}::uuid`;
  const [page] = await tx.query<{ read: number; last: string | null; ids: string[] }>(
    `with page as materialized (
       select r.id, r.type_id = $2::uuid and ${holds} as hit
         from ${tableOf(type)} r
        where r.tenant_id = $1::uuid ${from}
        order by r.id
        limit $3::int)
     select count(*)::int as read,
            (select p.id::text from page p order by p.id desc limit 1) as last,
            array(select p.id::text from page p where p.hit order by p.id) as ids
       from page`,
    params,
  );
  if (!page) return { ids: [], next: null };
  return { ids: page.ids, next: page.read < limit ? null : page.last };
}
