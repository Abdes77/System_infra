// The pieces of a CSV import that `records.importCsv`, `records.importStart` and the job
// `records.import` share (docs/design/part-06.md 2.11, track T06C): the parser, the header check
// (only the columns of visible fields, `duplicate_column`, `unknown_column`), reading one data
// row into field values, the store's refusal of a row as import errors, the write of one row
// (create, or in `upsert` update the readable record with that id) with an optional `commandId`
// (records.md §6.14), and the count of rows that would create a record, for the quota
// `records.count`. Every write goes through the record store, so every rule of permissions.md
// holds and every row has its audit entry. The file format is the one of `csv.ts`.
// A `legalEntity` cell is a legal entity's code or id (docs/design/part-14.md 4.5):
// `resolveEntities` turns it into the id of one of the tenant's own entities, for every import and
// before a row is looked up, compared or checked.
//
// Matching by a field (docs/design/part-09.md 2.44, track T09F): an `upsert` import may name a
// match field. `matchFieldOf` says whether the person may match by it; `writeRow` then finds the
// record by the row's value of that field, in its stored form and through the importer's own
// store, instead of by an id, and writes nothing for a record that already holds the row's values.
import { isDeepStrictEqual } from 'node:util';
import { ForbiddenError, type TenantDb, ValidationError } from '@erp/db';
import {
  applyDefaults,
  ConflictError,
  dropNumbered,
  dropSystem,
  FIELD_TYPES,
  type FieldDef,
  GET_MANY_IDS_MAX,
  LIST_LIMIT_MAX,
  type ListResult,
  type Literal,
  type Money,
  NotFoundError,
  QueryLimitError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  refuseSystemRows,
  type TypePolicy,
  withoutNumberedRequired,
  withoutSystemFields,
} from '@erp/records';
import { type LegalEntity, listEntities } from '@erp/records/entities';
import {
  documentTypeOf,
  fieldOfColumn,
  normalizeValue,
  type SchemaView,
  typedTableOf,
  validateValues,
  withDefaults,
} from '@erp/records/model';

/** The most rows and bytes one import takes. */
export const IMPORT_MAX_ROWS = 5000;
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
/** The most row errors an import answers with. */
export const IMPORT_MAX_ERRORS = 100;
/** The most rows `records.importCsv` writes in the request; more go through `importStart`. */
export const IMPORT_INLINE_MAX_ROWS = 200;
/** The most rows one stored chunk of an import holds. */
export const IMPORT_CHUNK_ROWS = 500;
/** The job that writes a started import, step T06CS06; its event is `job.records.import`. */
export const RECORDS_IMPORT_JOB = 'records.import';

export const LIST_SEPARATOR = '|';
/** What joins the ids of a `multiReference` cell (design part 03, 4.9). */
export const REFERENCE_SEPARATOR = ';';
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type ImportMode = 'create' | 'upsert';

// ---------- format ----------

// A cell looks like a formula when its first sign behind blanks of any kind is `=`, `+`, `-` or `@` or
// one of their full-width forms. The cell is the spreadsheet's, not ours: one that splits a line
// at `;` (its default in most of Europe) or at a tab finds our cell in the middle of a line, where the
// quotes around it are ordinary characters. A `;`, a tab or a line break inside our text then begins
// a cell of its own, whose opening quotes it takes off. So a formula sign counts at the start of the
// text and after each of these. A tab or a carriage return at the start counts whatever follows it.
//
// The export puts a `'` directly in front of such a sign, behind the blanks, and the import takes it
// away again. A sign that has apostrophes in front of it already gets one more, so nothing a person
// wrote is lost: `restore` undoes `neutralise` for every text. Directly in front, because a file
// written before blanks counted then reads as it did, but for a text that itself has apostrophes
// between its blanks and the sign or before a full-width sign: a new file writes another text that
// way, and nothing in the file tells the two apart. `(?<!')` and the order of the tests keep both linear.
const SIGN = '[=+\\-@\\uff1d\\uff0b\\uff0d\\uff20]';
/** All of Unicode's white space (`\s` has every one but U+0085), and the signs without a width. */
const BLANK = '[\\s\\u0085\\u200b-\\u200d\\u2060]';
/** Where a cell of the spreadsheet's begins, with its blanks. */
const CELL_START = `(?:^|[;\\t\\r\\n]"*)${BLANK}*`;
const FORMULA_START = new RegExp(`(?<!')(?='*${SIGN})(?<=${CELL_START})|^(?='*[\\t\\r])`, 'g');
/** The apostrophe `neutralise` put in front of a formula sign. */
const NEUTRALISED = new RegExp(`(?<!')'(?='*${SIGN})(?<=${CELL_START}')|^'(?='*[\\t\\r])`, 'g');

/** Text for a cell in which no spreadsheet finds a formula (CSV injection). */
export function neutralise(text: string): string {
  return text.replace(FORMULA_START, "'");
}
/** The reverse of `neutralise`, for a file the export wrote. */
export function restore(text: string): string {
  return text.replace(NEUTRALISED, '');
}

/**
 * The rows of a CSV text (RFC 4180: quoted cells, doubled quotes, line breaks inside quotes). With
 * `maxRows`: the first `maxRows` rows that are not blank, and the rest is not read, so a text of an
 * outside system that is all line breaks does not become millions of rows in memory.
 */
export function parseCsv(input: string, maxRows?: number): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let at = 0;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (maxRows === undefined || !isBlankRow(row)) rows.push(row);
    row = [];
  };
  while (at < text.length && (maxRows === undefined || rows.length < maxRows)) {
    const ch = text[at] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (text[at + 1] === '"') {
          cell += '"';
          at += 1;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') inQuotes = true;
    else if (ch === ',') endCell();
    else if (ch === '\r') {
      if (text[at + 1] === '\n') at += 1;
      endRow();
    } else if (ch === '\n') endRow();
    else cell += ch;
    at += 1;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

// ---------- columns ----------

export interface Column {
  header: string;
  field: FieldDef;
  /** `money` has a second column for the currency. */
  part: 'value' | 'currency';
}
/** A column of an import's header: a field's column, the record id, or one that was refused. */
export type HeaderColumn = Column | 'id' | null;

export const policyOf = (
  policy: { types: Record<string, TypePolicy>; all?: TypePolicy },
  typeId: string,
): TypePolicy | undefined => policy.types[typeId] ?? policy.all;

/** The fields the caller may see: every field of the type but the hidden ones. */
export function visibleFields(type: RecordTypeDef, rule: TypePolicy | undefined): FieldDef[] {
  const hidden = new Set(rule?.hidden ?? []);
  return type.fields.filter((f) => !hidden.has(f.id));
}

export function columnsOf(fields: readonly FieldDef[]): Column[] {
  return fields.flatMap((field): Column[] =>
    field.type === 'money'
      ? [
          { header: field.key, field, part: 'value' },
          { header: `${field.key}_currency`, field, part: 'currency' },
        ]
      : [{ header: field.key, field, part: 'value' }],
  );
}

/** Field id to short key, for the errors of a row. */
export const fieldKeys = (type: RecordTypeDef): ReadonlyMap<string, string> =>
  new Map(type.fields.map((f) => [f.id, f.key] as const));

/** The fields an import never writes: hidden and read-only ones (permissions.md §4.1). */
export const lockedFields = (rule: TypePolicy | undefined): ReadonlySet<string> =>
  new Set([...(rule?.hidden ?? []), ...(rule?.readonly ?? [])]);

/**
 * Whether a role may import into the type at all: `create` needs the right to create, `upsert`
 * the right to create or to update. Anything finer is judged by the store row by row.
 */
export function mayImport(rule: TypePolicy | undefined, mode: ImportMode): boolean {
  const may = (action: 'create' | 'update') => rule?.[action].allow === true;
  return mode === 'create' ? may('create') : may('create') || may('update');
}

export interface ImportError {
  row: number;
  field: string | null;
  message: string;
}

/** A column the import did not take: `computed`, the column of a computed field. */
export interface ImportNotice {
  field: string;
  code: 'computed';
}

/** A field whose value is a formula's (any mode): the file never sets it. */
export const isComputed = (field: FieldDef): boolean =>
  field.computed !== undefined && field.computed !== null;

/**
 * The header of an import: only the columns of visible fields and `id`. A hidden field is as
 * unknown as any. The errors (row 1) name each duplicate or unknown column; any error refuses
 * the whole file. The column of a visible computed field (docs/design/part-07.md 2.21, 2.25) is
 * dropped and named once in `notices`, as the store would drop the value anyway.
 */
export function readHeader(
  type: RecordTypeDef,
  rule: TypePolicy | undefined,
  header: readonly string[],
): { columns: HeaderColumn[]; errors: ImportError[]; notices: ImportNotice[] } {
  const byHeader = new Map<string, Column>();
  for (const column of columnsOf(visibleFields(type, rule))) byHeader.set(column.header, column);
  const seen = new Set<string>();
  const errors: ImportError[] = [];
  const notices: ImportNotice[] = [];
  const columns = header.map((raw): HeaderColumn => {
    const name = raw.trim();
    let ok = true;
    if (seen.has(name)) {
      errors.push({ row: 1, field: name, message: 'duplicate_column' });
      ok = false;
    }
    seen.add(name);
    const column = name === 'id' ? 'id' : byHeader.get(name);
    if (column === undefined) {
      errors.push({ row: 1, field: name, message: 'unknown_column' });
      ok = false;
    }
    if (ok && column !== undefined && column !== 'id' && isComputed(column.field)) {
      if (!notices.some((n) => n.field === column.field.key)) {
        notices.push({ field: column.field.key, code: 'computed' });
      }
      return null;
    }
    return ok ? (column ?? null) : null;
  });
  return { columns, errors, notices };
}

// ---------- the match field (docs/design/part-09.md 2.44) ----------

/**
 * The field an `upsert` import matches its records by, or why it cannot. `match_unusable` is one
 * answer for an id that is no field of the type, a field hidden from the person (every field of a
 * type they cannot read is), a read-only, computed or numbered one, one without a column in the
 * header, a type that has no `in`, and a `legalEntity` one, whose cell may be a code while the
 * lookup needs the stored id: it tells nothing of a field the person cannot see.
 * `match_not_indexed`: a usable field the record index does not keep.
 */
export function matchFieldOf(
  type: RecordTypeDef,
  rule: TypePolicy | undefined,
  columns: readonly HeaderColumn[],
  fieldId: string,
): { field: FieldDef } | { code: 'match_unusable' | 'match_not_indexed' } {
  const field = visibleFields(type, rule).find((f) => f.id === fieldId);
  if (
    !field ||
    rule?.read.allow !== true ||
    rule.readonly.includes(field.id) ||
    isComputed(field) ||
    (field.autoNumber !== undefined && field.autoNumber !== null) ||
    !columns.some((c) => c !== null && c !== 'id' && c.field.id === field.id) ||
    !FIELD_TYPES[field.type].ops.includes('in') ||
    field.type === 'legalEntity'
  ) {
    return { code: 'match_unusable' };
  }
  return field.indexed === true ? { field } : { code: 'match_not_indexed' };
}

/**
 * A value of the match field in the form the store keeps and a filter compares, null for no value,
 * or the code the store refuses it with.
 */
function storedMatch(
  field: FieldDef,
  value: unknown,
): { value: Literal | null } | { code: string } {
  const result = normalizeValue(field, value);
  return result.ok ? { value: result.value as Literal | null } : { code: result.code };
}

/** The stored form of a data row's match value; null when it has none or a refused one. */
export function matchValueOf(
  columns: readonly HeaderColumn[],
  field: FieldDef,
  cells: readonly string[],
): Literal | null {
  const at = columns.findIndex((c) => c !== null && c !== 'id' && c.field.id === field.id);
  const value = at < 0 ? null : parseCell(field, restore(cells[at] ?? ''));
  if (value === 'invalid') return null;
  const stored = storedMatch(field, value);
  return 'code' in stored ? null : stored.value;
}

/**
 * The one record the importer can read whose match field holds the row's value, null for none. A
 * record they cannot read counts as not there. No value is `match_missing`, a second record
 * `ambiguous_match`, a value the field cannot hold the store's own code.
 */
async function findMatch(
  store: RecordStore,
  type: RecordTypeDef,
  field: FieldDef,
  values: Values,
): Promise<RecordRow | null> {
  const refuse = (code: string) => new ValidationError([{ path: field.id, code }]);
  const stored = storedMatch(field, values[field.id]);
  if ('code' in stored) throw refuse(stored.code);
  if (stored.value === null) throw refuse('match_missing');
  const { rows } = await store.list({
    typeId: type.id,
    filter: {
      v: 1,
      root: { op: 'eq', left: { field: field.id }, right: { value: stored.value } },
    },
    limit: 2,
  });
  if (rows.length > 1) throw refuse('ambiguous_match');
  return rows[0] ?? null;
}

/**
 * True when an update of `record` with `values` would change nothing: the values the store would
 * write (locked, numbered, computed and system ones dropped as it drops them) are valid, and each
 * equals the record's in its stored form, null as no value or as the default of a column that is
 * never empty. False for a refused value, so that the store reports it.
 */
function holdsValues(
  type: RecordTypeDef,
  record: RecordRow,
  values: Values,
  locked: ReadonlySet<string>,
): boolean {
  const computed = new Set(type.fields.filter(isComputed).map((f) => f.id));
  const sent = Object.entries(values).filter(([id]) => !locked.has(id) && !computed.has(id));
  const open = dropSystem(type, dropNumbered(type, Object.fromEntries(sent)));
  const { values: stored, issues } = validateValues(type, open, 'update');
  if (issues.length > 0) return false;
  return Object.entries(withDefaults(type, stored)).every(([id, value]) =>
    isDeepStrictEqual(value ?? null, record.values[id] ?? null),
  );
}

// ---------- rows ----------

export type Cell = { field: string | null; message: string };
export type Values = Record<string, string | number | boolean | Money | string[] | null>;
/**
 * One data row read into values, keyed by field id, or what is wrong with its cells. `version` is
 * the version of the record the row was decided on: never read from a cell, only set by the job
 * `records.import` from a stored line that carries one.
 */
export interface ParsedRow {
  id: string | undefined;
  version?: number | undefined;
  values: Values;
  errors: Cell[];
}

/** A row the import skips: every cell empty. */
export const isBlankRow = (cells: readonly string[]): boolean =>
  cells.every((c) => c.trim() === '');

/** The values of one data row, keyed by field id, or what is wrong with its cells. */
export function readRow(
  columns: readonly HeaderColumn[],
  cells: readonly string[],
  keyOf: ReadonlyMap<string, string>,
): ParsedRow {
  const errors: Cell[] = [];
  const values: Values = {};
  const money = new Map<string, { amount?: string; currency?: string; key: string }>();
  let id: string | undefined;
  if (cells.length > columns.length && cells.slice(columns.length).some((c) => c.trim() !== '')) {
    errors.push({ field: null, message: 'too_many_cells' });
  }
  for (const [at, column] of columns.entries()) {
    if (column === null) continue;
    const text = restore(cells[at] ?? '');
    if (column === 'id') {
      if (text.trim() !== '') id = text.trim().toLowerCase();
      continue;
    }
    // The names of an export's attachment column are not file ids: the import ignores it.
    if (column.field.type === 'attachment') continue;
    const key = keyOf.get(column.field.id) ?? column.header;
    if (column.field.type === 'money') {
      const slot = money.get(column.field.id) ?? { key };
      slot[column.part === 'value' ? 'amount' : 'currency'] = text.trim();
      money.set(column.field.id, slot);
      continue;
    }
    const value = parseCell(column.field, text);
    if (value === 'invalid') errors.push({ field: key, message: 'invalid_type' });
    else values[column.field.id] = value;
  }
  for (const [fieldId, { amount = '', currency = '', key }] of money) {
    if (amount === '' && currency === '') values[fieldId] = null;
    else if (!/^[+-]?\d+$/.test(amount) || !Number.isSafeInteger(Number(amount))) {
      errors.push({ field: key, message: 'invalid_format' });
    } else values[fieldId] = { amount: Number(amount), currency: currency.toUpperCase() };
  }
  if (id !== undefined && !UUID.test(id)) errors.push({ field: 'id', message: 'invalid_id' });
  return { id, values, errors };
}

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** The value of one cell; `null` for an empty one, `'invalid'` when it cannot be read as the type. */
function parseCell(field: FieldDef, text: string): Values[string] | 'invalid' {
  if (field.type === 'longText') return text === '' ? null : text;
  const trimmed = text.trim();
  if (trimmed === '') return null;
  switch (field.type) {
    case 'number': {
      if (!NUMBER.test(trimmed)) return 'invalid';
      const n = Number(trimmed);
      return Number.isFinite(n) ? n : 'invalid';
    }
    case 'boolean': {
      const lower = trimmed.toLowerCase();
      return lower === 'true' ? true : lower === 'false' ? false : 'invalid';
    }
    case 'multiChoice':
    case 'multiReference': {
      const ids = trimmed
        .split(field.type === 'multiReference' ? REFERENCE_SEPARATOR : LIST_SEPARATOR)
        .map((s) => s.trim())
        .filter((s) => s !== '');
      return ids.length === 0 ? null : ids;
    }
    default:
      return trimmed;
  }
}

// ---------- legal entities ----------

/** The tenant's own legal entities, archived ones too, as an import looks its cells up. */
export interface EntityIndex {
  byId: ReadonlyMap<string, LegalEntity>;
  byCode: ReadonlyMap<string, LegalEntity>;
  /** `null` while the tenant has no default entity. */
  defaultId: string | null;
}

const entityIndex = (entities: readonly LegalEntity[]): EntityIndex => ({
  byId: new Map(entities.map((e) => [e.id, e])),
  byCode: new Map(entities.map((e) => [e.code, e])),
  defaultId: entities.find((e) => e.isDefault)?.id ?? null,
});

/**
 * The legal entities an import needs, read once through the tenant's own handle: when the file has a
 * `legalEntity` column the importer may write, and with `checks` (rows may be checked by `dryCheck`:
 * a dry run, or a job with a match field) also when the type has a `required` one, which the store
 * would fill with the default entity, or an open one with a default formula, whose result the store
 * would check. Else `null`, nothing read.
 */
export async function importEntities(
  db: TenantDb,
  type: RecordTypeDef,
  columns: readonly HeaderColumn[],
  locked: ReadonlySet<string>,
  checks: boolean,
): Promise<EntityIndex | null> {
  const inFile = columns.some(
    (c) => c !== null && c !== 'id' && c.field.type === 'legalEntity' && !locked.has(c.field.id),
  );
  const filled =
    checks &&
    type.fields.some(
      (f) =>
        f.type === 'legalEntity' &&
        (f.required || (f.defaultValue !== undefined && !locked.has(f.id))),
    );
  return inFile || filled ? entityIndex(await listEntities(db)) : null;
}

/**
 * `row` (of `readRow`) with every `legalEntity` cell as the id of one of `entities`: a UUID
 * is an id, anything else a code, both in any case. What names none is the cell error
 * `unknown_entity`, the same whether another tenant has it or nobody. A cell of a field the
 * importer may not write is left out unread (permissions.md §4.1); a blank cell stays `null`.
 * Archived entities resolve: the store says whether one may be set.
 */
export function resolveEntities(
  row: ParsedRow,
  columns: readonly HeaderColumn[],
  entities: EntityIndex | null,
  locked: ReadonlySet<string>,
  keyOf: ReadonlyMap<string, string>,
): ParsedRow {
  const values: Values = { ...row.values };
  const errors = [...row.errors];
  for (const column of columns) {
    if (column === null || column === 'id' || column.field.type !== 'legalEntity') continue;
    const fieldId = column.field.id;
    if (locked.has(fieldId)) {
      delete values[fieldId];
      continue;
    }
    const text = values[fieldId];
    if (typeof text !== 'string') continue;
    const id = text.toLowerCase();
    const found = UUID.test(id) ? entities?.byId.get(id) : entities?.byCode.get(text.toUpperCase());
    if (found) values[fieldId] = found.id;
    else {
      delete values[fieldId];
      errors.push({ field: keyOf.get(fieldId) ?? column.header, message: 'unknown_entity' });
    }
  }
  return { id: row.id, values, errors };
}

// ---------- the write ----------

/** What the store reports for a row, as import errors. */
export function rowErrors(error: unknown, keyOf: ReadonlyMap<string, string>): Cell[] {
  if (error instanceof ValidationError) {
    return error.issues.map((i) => ({
      field: keyOf.get(i.path) ?? (i.path === '' ? null : i.path),
      message: i.code,
    }));
  }
  if (error instanceof ForbiddenError) return [{ field: null, message: 'forbidden' }];
  if (error instanceof NotFoundError) return [{ field: null, message: 'not_found' }];
  if (error instanceof ConflictError) return [{ field: null, message: 'conflict' }];
  throw error;
}

/** What a dry run checks a row against instead of writing it (`dryCheck`). */
export interface DryRow {
  rule: TypePolicy | undefined;
  locked: ReadonlySet<string>;
  /** What `importEntities` read, when the import needs it. */
  entities?: EntityIndex | null | undefined;
  /** The values with the type's default formulas applied, as the store's `create` applies them. */
  defaults?:
    | ((values: Record<string, unknown>, id: string | undefined) => Record<string, unknown>)
    | undefined;
  /** On a line table, the type of its documents. */
  documentType?: RecordTypeDef | null | undefined;
  /** The documents of the lines as the importer reads them, by id: each is read once. */
  documents?: Map<string, RecordRow | null> | undefined;
}

/** The `DryRow` of an import of `type` by `actor`; `entities` is what `importEntities` read. */
export function dryRowOf(
  importer: { schema: SchemaView; actor: { userId: string | null } },
  type: RecordTypeDef,
  rule: TypePolicy | undefined,
  locked: ReadonlySet<string>,
  entities: EntityIndex | null,
): DryRow {
  const formulas = { ...importer, now: () => new Date() };
  const parent = typedTableOf(type)?.parent;
  return {
    rule,
    locked,
    entities,
    defaults: (values, id) => applyDefaults(formulas, type, values, id === undefined ? {} : { id }),
    documentType: parent ? documentTypeOf(importer.schema, parent.table) : null,
    documents: new Map(),
  };
}

/** What `dryCheck` needs to answer as the store does, beyond the type and the rights. */
export interface DryContext {
  /** The tenant's legal entities, null when the import needs none (`importEntities`). */
  index: EntityIndex | null;
  /** The values of the record an update would change. */
  stored?: Readonly<Record<string, unknown>> | undefined;
  /** See `DryRow`. */
  defaults?: DryRow['defaults'];
}

/** How `writeRow` finds the record of an `upsert` row by a field instead of by its id. */
export interface RowMatch {
  /** The match field, as `matchFieldOf` answered it. */
  match?: FieldDef | undefined;
  /** The fields the store drops for the importer (`lockedFields`): they change no record. */
  locked?: ReadonlySet<string> | undefined;
  /**
   * Asked once the record is found and before it is written: what to check the row against
   * instead, when a later row of the same match value is written already (the job, on a run that
   * starts over). Asked after the lookup, so a write in between fails the update's version.
   */
  overtaken?: (() => Promise<DryRow | undefined>) | undefined;
  /** Called right before a record would be made; what it throws is the answer for the row. */
  beforeCreate?: (() => void | Promise<void>) | undefined;
}

const NONE: ReadonlySet<string> = new Set();

/**
 * The values to check an overtaken row against. `record` has the values of a later row by now, so
 * an archived entity of the row looks newly set also when the record held it and the row changed
 * nothing. Where the record's newest changes show that it gave that entity up, it counts as held.
 */
async function storedBefore(
  store: RecordStore,
  type: RecordTypeDef,
  record: RecordRow,
  values: Values,
  { locked, entities }: DryRow,
): Promise<Readonly<Record<string, unknown>>> {
  const archived = type.fields.filter(({ id, type: kind }) => {
    if (kind !== 'legalEntity' || locked.has(id) || values[id] === record.values[id]) return false;
    return (entities?.byId.get(String(values[id]))?.archivedAt ?? null) !== null;
  });
  if (archived.length === 0) return record.values;
  const { entries } = await store.history(type.id, record.id);
  const held = archived.filter(({ id }) => entries.some((e) => e.changes[id]?.[0] === values[id]));
  return { ...record.values, ...Object.fromEntries(held.map(({ id }) => [id, values[id]])) };
}

/**
 * Writes one read row through the store: in `upsert` the readable record with the row's id is
 * updated (at its present version), otherwise a record is created (with the row's id when it has
 * one). `commandId` makes the write repeat-safe (records.md §6.14). With `dry` nothing is written:
 * the row is checked by `dryCheck`. With `match` (mode `upsert`) the record is the one that holds
 * the row's value of that field (`findMatch`), and one that already holds every value of the row
 * is left alone: `'unchanged'`, no write and no claim of `commandId`; so is one a later row was
 * written to (`overtaken`), once the row is checked as `dry` does. Answers what the row did or
 * would do; a refusal of the store is thrown (`rowErrors` reads it).
 *
 * A row with a `version` is updated at that version instead (the store merges it or refuses it,
 * records.md §6.9) and never creates: without a readable record it is a `NotFoundError`, in a dry
 * run too; a dry run does not judge the version itself. With a match as well it is refused
 * (`invalid_row`): the record the field finds need not be the one the version belongs to.
 */
export async function writeRow(
  store: RecordStore,
  type: RecordTypeDef,
  mode: ImportMode,
  row: { id: string | undefined; version?: number | undefined; values: Values },
  options: { commandId?: string | undefined; dry?: DryRow | undefined } & RowMatch = {},
): Promise<'created' | 'updated' | 'unchanged'> {
  const { id, values } = row;
  const command = options.commandId !== undefined ? { commandId: options.commandId } : {};
  const match = mode === 'upsert' ? options.match : undefined;
  if (match && row.version !== undefined) {
    throw new ValidationError([{ path: '', code: 'invalid_row' }]);
  }
  let existing: RecordRow | null = null;
  const check = (
    { rule, locked, entities, defaults }: DryRow,
    stored: Readonly<Record<string, unknown>> | undefined,
  ) =>
    dryCheck(type, rule, locked, existing !== null, id, values, {
      index: entities ?? null,
      stored,
      defaults,
    });
  if (match) {
    existing = await findMatch(store, type, match, values);
    if (existing && holdsValues(type, existing, values, options.locked ?? NONE)) return 'unchanged';
    const over = await options.overtaken?.();
    if (over) {
      check(over, existing ? await storedBefore(store, type, existing, values, over) : undefined);
      return 'unchanged';
    }
  } else if (mode === 'upsert' && id !== undefined) {
    existing = await store.get(type.id, id);
  }
  if (row.version !== undefined && !existing) throw new NotFoundError();
  if (options.dry) {
    const document = dryDocument(store, type, existing, values, options.dry);
    await document.before();
    check(options.dry, existing?.values);
    await document.after();
  } else if (existing) {
    await store.update(type.id, existing.id, {
      expectedVersion: row.version ?? existing.version,
      values,
      ...command,
    });
  } else {
    await options.beforeCreate?.();
    await store.create(type.id, { ...(id !== undefined ? { id } : {}), values, ...command });
  }
  return existing ? 'updated' : 'created';
}

/**
 * What the store refuses of a row on a table of documents (docs/design/part-15.md D5; records.md
 * §6.8, §6.9), told without writing: a change of a document that is not a draft or of a line of one,
 * and a line without a draft the importer can read. A document they cannot read is `document_parent`,
 * like one that does not exist. What is hidden from the importer (the status, the document of a
 * stored line) is left to the real run, and so is every type on no such table.
 */
function dryDocument(
  store: RecordStore,
  type: RecordTypeDef,
  existing: RecordRow | null,
  values: Values,
  { rule, locked, documentType, documents = new Map() }: DryRow,
) {
  const table = typedTableOf(type);
  const parent = table?.parent ? fieldOfColumn(type, table.parent.column) : null;
  const refuse = (path: string, code: string) => new ValidationError([{ path, code }]);
  const checkDraft = (of: RecordTypeDef, row: RecordRow): void => {
    const status = row.values[fieldOfColumn(of, 'status')?.id ?? ''] ?? 'draft';
    if (status !== 'draft') throw refuse(Object.keys(values)[0] ?? 'id', 'document_posted');
  };
  const read = async (id: string): Promise<RecordRow | null> => {
    let document = documents.get(id);
    if (document === undefined && documentType) {
      document = await store.get(documentType.id, id).catch((error: unknown) => {
        // No read rule for the documents.
        if (error instanceof ForbiddenError) return null;
        throw error;
      });
      documents.set(id, document);
    }
    return document ?? null;
  };
  /** Every document is there before the state of one is judged, as the store's `checkParents` does. */
  const checkParents = async (ids: readonly unknown[]): Promise<void> => {
    if (parent === null) return;
    const found: RecordRow[] = [];
    for (const id of ids) {
      const document = typeof id === 'string' ? await read(id) : null;
      if (document === null) {
        throw refuse(rule?.hidden.includes(parent.id) ? '' : parent.id, 'document_parent');
      }
      found.push(document);
    }
    for (const document of found) checkDraft(documentType as RecordTypeDef, document);
  };
  /** The document the row names: null for none, undefined when it names nothing the store reads. */
  const named = (): Literal | null | undefined => {
    if (!parent || locked.has(parent.id) || !Object.hasOwn(values, parent.id)) return undefined;
    const stored = storedMatch(parent, values[parent.id]);
    return 'code' in stored ? undefined : stored.value;
  };
  return {
    /** Of an update, before its values are judged. */
    before: async (): Promise<void> => {
      refuseSystemRows(type);
      if (!existing || rule?.update.allow !== true) return;
      if (table?.document) checkDraft(type, existing);
      const was = parent ? existing.values[parent.id] : undefined;
      await checkParents([was, named()].filter((id) => typeof id === 'string'));
    },
    /** Once the values are sound: a new line, and one that is taken from its document. */
    after: async (): Promise<void> => {
      if (!existing || named() === null) await checkParents([named()]);
    },
  };
}

/**
 * Writes one row of a started import with the command id stored with it (records.md §6.14), as
 * `writeRow` does, at the row's `version` when its stored line carries one (`importStart` writes
 * none; a later module of the server may). The store claims the command id before it judges the
 * version, so a replay is never refused as `conflict`. A row whose command was carried out before
 * is answered `'written'`, never refused: the `ValidationError` `key_reused` (an `upsert` row that
 * was first created, then seen as an existing record after a crash, claims its id for an update),
 * and a `NotFoundError` when `claimed(commandId)` says the id is in the command log (the replay
 * found the record, but the importer cannot read it now). Any other refusal of the store is thrown
 * as `writeRow` throws it.
 */
export async function writeCommandRow(
  store: RecordStore,
  type: RecordTypeDef,
  mode: ImportMode,
  row: { id: string | undefined; version?: number | undefined; values: Values },
  commandId: string,
  claimed: (commandId: string) => Promise<boolean>,
  found: RowMatch = {},
): Promise<'created' | 'updated' | 'unchanged' | 'written'> {
  try {
    return await writeRow(store, type, mode, row, { ...found, commandId });
  } catch (error) {
    if (
      error instanceof ValidationError &&
      error.issues.some((i) => i.path === 'commandId' && i.code === 'key_reused')
    ) {
      return 'written';
    }
    if (error instanceof NotFoundError && (await claimed(commandId))) return 'written';
    throw error;
  }
}

/**
 * The number of data rows that would create a record, for the quota `records.count`: in `create`
 * every row that is not blank; in `upsert` the rows without an id, plus each id (once) that names
 * no record of the type the caller can read (`writeRow` creates those). A row whose id is not a
 * UUID is refused by `readRow` and creates nothing. The readable ids are found with
 * `store.getMany`, `GET_MANY_IDS_MAX` ids a call. With `match` (mode `upsert`): the distinct match
 * values that no readable record holds (`unmatchedValues`); a row without one creates nothing.
 */
export async function rowsToCreate(
  store: RecordStore,
  typeId: string,
  mode: ImportMode,
  columns: readonly HeaderColumn[],
  body: readonly (readonly string[])[],
  match?: FieldDef,
): Promise<number> {
  const rows = body.filter((cells) => !isBlankRow(cells));
  if (mode === 'upsert' && match) return unmatchedValues(store, typeId, columns, rows, match);
  const idAt = columns.indexOf('id');
  if (mode === 'create' || idAt < 0) return rows.length;
  let withoutId = 0;
  const ids = new Set<string>();
  for (const cells of rows) {
    const id = restore(cells[idAt] ?? '')
      .trim()
      .toLowerCase();
    if (id === '') withoutId += 1;
    else if (UUID.test(id)) ids.add(id);
  }
  const wanted = [...ids];
  let readable = 0;
  for (let at = 0; at < wanted.length; at += GET_MANY_IDS_MAX) {
    readable += (await store.getMany(typeId, wanted.slice(at, at + GET_MANY_IDS_MAX))).length;
  }
  return withoutId + wanted.length - readable;
}

/** The most match values one `in` filter of `unmatchedValues` holds, and the most pages it reads. */
export const MATCH_COUNT_VALUES = 100;
export const MATCH_COUNT_PAGES = 10;

/**
 * How many distinct match values of `rows` no record the importer can read holds, each looked up
 * in the form `findMatch` looks it up. A value not seen counts as a create, the safe side for a
 * quota: one behind more pages of duplicates than are read, and every one left when the store
 * refuses the lookup on a large type (the job then waits or ends by the same refusal).
 */
async function unmatchedValues(
  store: RecordStore,
  typeId: string,
  columns: readonly HeaderColumn[],
  rows: readonly (readonly string[])[],
  match: FieldDef,
): Promise<number> {
  const wanted = new Set<Literal>();
  for (const cells of rows) {
    const value = matchValueOf(columns, match, cells);
    if (value !== null) wanted.add(value);
  }
  const all = [...wanted];
  let known = 0;
  try {
    for (let at = 0; at < all.length; at += MATCH_COUNT_VALUES) {
      const asked = all.slice(at, at + MATCH_COUNT_VALUES);
      const left = new Set<unknown>(asked);
      let cursor: string | null = null;
      for (let page = 0; page < MATCH_COUNT_PAGES && left.size > 0; page += 1) {
        const found: ListResult = await store.list({
          typeId,
          filter: {
            v: 1,
            root: {
              op: 'in',
              left: { field: match.id },
              right: asked.map((value) => ({ value })),
            },
          },
          limit: LIST_LIMIT_MAX,
          ...(cursor !== null ? { cursor } : {}),
        });
        for (const record of found.rows) if (left.delete(record.values[match.id])) known += 1;
        cursor = found.nextCursor;
        if (cursor === null) break;
      }
    }
  } catch (error) {
    if (!(error instanceof QueryLimitError)) throw error;
  }
  return all.length - known;
}

/**
 * What a dry run can tell without writing: the permissions that do not depend on a record, and
 * the validation of the values exactly as the store applies it (locked fields dropped first, and
 * the value of a field with `autoNumber`, which the store gives and never requires of the caller,
 * and so of a system field of a document table; a type whose rows only the system makes is refused
 * as forbidden: records.md §6.8). A locked `required` field that the store cannot give refuses a
 * create as forbidden, before validation and without naming the field (permissions.md §4.2): the
 * importer may not even see it. With `context`, what the store gives a create before it validates: the default
 * of every field that was not sent (a locked one too, but for a locked `legalEntity` field, about
 * which a row is told nothing), then, with the tenant's entities, the default entity for an empty
 * `required` `legalEntity` field; and an entity newly set must be one of the tenant's
 * (`unknown_entity`) that is live (`archived_entity`).
 * Conditions on a record (own records only) are judged by the store on the real run.
 */
export function dryCheck(
  type: RecordTypeDef,
  rule: TypePolicy | undefined,
  locked: ReadonlySet<string>,
  exists: boolean,
  id: string | undefined,
  values: Values,
  context?: DryContext,
): void {
  refuseSystemRows(type);
  const action = exists ? 'update' : 'create';
  if (rule?.[action].allow !== true) throw new ForbiddenError();
  const sent = Object.fromEntries(Object.entries(values).filter(([f]) => !locked.has(f)));
  const open: Record<string, unknown> = dropSystem(type, dropNumbered(type, sent));
  const own = withoutSystemFields(type);
  const entityFields = own.fields.filter((f) => f.type === 'legalEntity');
  if (!exists) {
    const defaultId = context?.index?.defaultId ?? null;
    // records.md §6.8: the store gives a locked `legalEntity` field only from the default entity,
    // and never one with a default formula. Any other locked field it would have to be sent.
    const given = (f: FieldDef) =>
      f.type === 'legalEntity' && f.defaultValue === undefined && defaultId !== null;
    const mustGive = withoutNumberedRequired(own).fields;
    if (mustGive.some((f) => f.required && locked.has(f.id) && !given(f))) {
      throw new ForbiddenError();
    }
    const defaulted = context?.defaults?.({ ...open }, id) ?? open;
    for (const field of own.fields) {
      if (field.type === 'legalEntity' && locked.has(field.id)) continue;
      if (Object.hasOwn(defaulted, field.id)) open[field.id] = defaulted[field.id];
    }
    for (const field of entityFields) {
      const value = open[field.id] ?? null;
      const empty = value === null || (typeof value === 'string' && value.trim() === '');
      if (field.required && defaultId !== null && empty) open[field.id] = defaultId;
    }
  }
  const result = validateValues(exists ? type : withoutNumberedRequired(own), open, action);
  if (result.issues.length > 0) throw new ValidationError(result.issues);
  if (!exists && id !== undefined && !UUID.test(id)) {
    throw new ValidationError([{ path: 'id', code: 'invalid_id' }]);
  }
  const index = context?.index;
  if (!index) return;
  const refused = entityFields.flatMap((field) => {
    const value = result.values[field.id];
    if (typeof value !== 'string' || context.stored?.[field.id] === value) return [];
    const entity = index.byId.get(value);
    if (entity === undefined) return [{ path: field.id, code: 'unknown_entity' }];
    return entity.archivedAt !== null ? [{ path: field.id, code: 'archived_entity' }] : [];
  });
  if (refused.length > 0) throw new ValidationError(refused);
}
