// The pieces of a CSV import that `records.importCsv`, `records.importStart` and the job
// `records.import` share (docs/design/part-06.md 2.11, track T06C): the parser, the header check
// (only the columns of visible fields, `duplicate_column`, `unknown_column`), reading one data
// row into field values, the store's refusal of a row as import errors, the write of one row
// (create, or in `upsert` update the readable record with that id) with an optional `commandId`
// (records.md §6.14), and the count of rows that would create a record, for the quota
// `records.count`. Every write goes through the record store, so every rule of permissions.md
// holds and every row has its audit entry. The file format is the one of `csv.ts`.
// A `legalEntity` cell is a legal entity's code or id (docs/design/part-14.md 4.5):
// `resolveEntities` turns it into the id of one of the tenant's own entities, for both imports.
import { ForbiddenError, type TenantDb, ValidationError } from '@erp/db';
import {
  ConflictError,
  dropNumbered,
  type FieldDef,
  GET_MANY_IDS_MAX,
  type Money,
  NotFoundError,
  type RecordStore,
  type RecordTypeDef,
  type TypePolicy,
  withoutNumberedRequired,
} from '@erp/records';
import { type LegalEntity, listEntities } from '@erp/records/entities';
import { validateValues } from '@erp/records/model';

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

/** A cell that a spreadsheet would run as a formula starts with one of these. */
const FORMULA_START = /^[=+\-@\t\r]/;
/** What the export puts in front of such a cell, and what the import takes away again. */
const NEUTRALISED = /^'[=+\-@\t\r]/;

/** Text for a cell: a value that starts like a formula gets a quote in front (CSV injection). */
export function neutralise(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}
/** The reverse of `neutralise`, for a file the export wrote. */
export function restore(text: string): string {
  return NEUTRALISED.test(text) ? text.slice(1) : text;
}

/** The rows of a CSV text (RFC 4180: quoted cells, doubled quotes, line breaks inside quotes). */
export function parseCsv(input: string): string[][] {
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
    rows.push(row);
    row = [];
  };
  while (at < text.length) {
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

// ---------- rows ----------

export type Cell = { field: string | null; message: string };
export type Values = Record<string, string | number | boolean | Money | string[] | null>;
/** One data row read into values, keyed by field id, or what is wrong with its cells. */
export interface ParsedRow {
  id: string | undefined;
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
 * `legalEntity` column the importer may write, and for a dry run also when the type has a
 * `required` one, which the store would fill with the default entity, or an open one with a default
 * formula, whose result the store would check. Else `null`, nothing read.
 */
export async function importEntities(
  db: TenantDb,
  type: RecordTypeDef,
  columns: readonly HeaderColumn[],
  locked: ReadonlySet<string>,
  dryRun: boolean,
): Promise<EntityIndex | null> {
  const inFile = columns.some(
    (c) => c !== null && c !== 'id' && c.field.type === 'legalEntity' && !locked.has(c.field.id),
  );
  const filled =
    dryRun &&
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
  defaults?: ((values: Record<string, unknown>) => Record<string, unknown>) | undefined;
}

/** What `dryCheck` needs to answer for `legalEntity` fields as the store does. */
export interface DryEntities {
  index: EntityIndex;
  /** The values of the record an update would change. */
  stored?: Readonly<Record<string, unknown>> | undefined;
  /** See `DryRow`. */
  defaults?: DryRow['defaults'];
}

/**
 * Writes one read row through the store: in `upsert` the readable record with the row's id is
 * updated (at its present version), otherwise a record is created (with the row's id when it has
 * one). `commandId` makes the write repeat-safe (records.md §6.14). With `dry` nothing is written:
 * the row is checked by `dryCheck`. Answers what the row did or would do; a refusal of the store
 * is thrown (`rowErrors` reads it).
 */
export async function writeRow(
  store: RecordStore,
  type: RecordTypeDef,
  mode: ImportMode,
  row: { id: string | undefined; values: Values },
  options: { commandId?: string | undefined; dry?: DryRow | undefined } = {},
): Promise<'created' | 'updated'> {
  const { id, values } = row;
  const command = options.commandId !== undefined ? { commandId: options.commandId } : {};
  const existing = mode === 'upsert' && id !== undefined ? await store.get(type.id, id) : null;
  if (options.dry) {
    const { rule, locked, entities, defaults } = options.dry;
    dryCheck(
      type,
      rule,
      locked,
      existing !== null,
      id,
      values,
      entities ? { index: entities, stored: existing?.values, defaults } : undefined,
    );
  } else if (existing) {
    await store.update(type.id, existing.id, {
      expectedVersion: existing.version,
      values,
      ...command,
    });
  } else {
    await store.create(type.id, { ...(id !== undefined ? { id } : {}), values, ...command });
  }
  return existing ? 'updated' : 'created';
}

/**
 * Writes one row of a started import with the command id `importStart` gave it (records.md §6.14),
 * as `writeRow` does. A row whose command was carried out before is answered `'written'`, never
 * refused: the `ValidationError` `key_reused` (an `upsert` row that was first created, then seen
 * as an existing record after a crash, claims its id for an update), and a `NotFoundError` when
 * `claimed(commandId)` says the id is in the command log (the replay found the record, but the
 * importer cannot read it now). Any other refusal of the store is thrown as `writeRow` throws it.
 */
export async function writeCommandRow(
  store: RecordStore,
  type: RecordTypeDef,
  mode: ImportMode,
  row: { id: string | undefined; values: Values },
  commandId: string,
  claimed: (commandId: string) => Promise<boolean>,
): Promise<'created' | 'updated' | 'written'> {
  try {
    return await writeRow(store, type, mode, row, { commandId });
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
 * `store.getMany`, `GET_MANY_IDS_MAX` ids a call.
 */
export async function rowsToCreate(
  store: RecordStore,
  typeId: string,
  mode: ImportMode,
  columns: readonly HeaderColumn[],
  body: readonly (readonly string[])[],
): Promise<number> {
  const rows = body.filter((cells) => !isBlankRow(cells));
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

/**
 * What a dry run can tell without writing: the permissions that do not depend on a record, and
 * the validation of the values exactly as the store applies it (locked fields dropped first, and
 * the value of a field with `autoNumber`, which the store gives and never requires of the caller:
 * records.md §6.8). A locked `required` field that the store cannot give refuses a create as
 * forbidden, before validation and without naming the field (permissions.md §4.2): the importer
 * may not even see it. With `entities`, the `legalEntity` fields as the store treats them too: on a
 * create an open one without a value gets the result of its default formula, an empty `required`
 * one the default entity, and an entity newly set must be one of the tenant's (`unknown_entity`)
 * that is live (`archived_entity`). Default formulas of other field types are not evaluated.
 * Conditions on a record (own records only) are judged by the store on the real run.
 */
export function dryCheck(
  type: RecordTypeDef,
  rule: TypePolicy | undefined,
  locked: ReadonlySet<string>,
  exists: boolean,
  id: string | undefined,
  values: Values,
  entities?: DryEntities,
): void {
  const action = exists ? 'update' : 'create';
  if (rule?.[action].allow !== true) throw new ForbiddenError();
  const open: Record<string, unknown> = dropNumbered(
    type,
    Object.fromEntries(Object.entries(values).filter(([f]) => !locked.has(f))),
  );
  const entityFields = type.fields.filter((f) => f.type === 'legalEntity');
  if (!exists) {
    const defaultId = entities?.index.defaultId ?? null;
    // records.md §6.8: the store gives a locked `legalEntity` field only from the default entity,
    // and never one with a default formula. Any other locked field it would have to be sent.
    const given = (f: FieldDef) =>
      f.type === 'legalEntity' && f.defaultValue === undefined && defaultId !== null;
    const mustGive = withoutNumberedRequired(type).fields;
    if (mustGive.some((f) => f.required && locked.has(f.id) && !given(f))) {
      throw new ForbiddenError();
    }
    const defaulted = entities?.defaults?.(open) ?? open;
    for (const field of entityFields) {
      if (!locked.has(field.id) && Object.hasOwn(defaulted, field.id)) {
        open[field.id] = defaulted[field.id];
      }
      const value = open[field.id] ?? null;
      const empty = value === null || (typeof value === 'string' && value.trim() === '');
      if (field.required && defaultId !== null && empty) open[field.id] = defaultId;
    }
  }
  const result = validateValues(exists ? type : withoutNumberedRequired(type), open, action);
  if (result.issues.length > 0) throw new ValidationError(result.issues);
  if (!exists && id !== undefined && !UUID.test(id)) {
    throw new ValidationError([{ path: 'id', code: 'invalid_id' }]);
  }
  if (!entities) return;
  const refused = entityFields.flatMap((field) => {
    const value = result.values[field.id];
    if (typeof value !== 'string' || entities.stored?.[field.id] === value) return [];
    const entity = entities.index.byId.get(value);
    if (entity === undefined) return [{ path: field.id, code: 'unknown_entity' }];
    return entity.archivedAt !== null ? [{ path: field.id, code: 'archived_entity' }] : [];
  });
  if (refused.length > 0) throw new ValidationError(refused);
}
