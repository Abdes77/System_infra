// `records.exportCsv` and `records.importCsv` (feature `records.csv`): CSV in and out of any record
// type with exactly the caller's own permissions. Both go through the record store only: the
// export reads page by page with `store.list` (hidden fields never reach it), the import writes
// each row with `store.create` or `store.update`, so every row has its audit entry and every
// rule of permissions.md holds. The file format: one header row of short keys (`id` first), a
// money field as two columns (`<key>` in minor units and `<key>_currency`), a multiple choice
// as its option ids joined by `|`, rows ended by CRLF, UTF-8 without a byte order mark. An
// `attachment` column holds the names of the record's files joined by `;`, read for the ids in the
// value the store returned (so a hidden field never reaches it); the import ignores the column. A
// `multiReference` cell is the record ids joined by `;`, read back the same way and checked id by
// id by the store. The value of a field with `autoNumber` is given by the store, never by the file.
// Each export writes the audit action and event `records.exported` `{ typeId, rows, truncated }`
// (design part 10, 2.27).
// Computed fields (docs/design/part-07.md 2.21, 2.25): the export has a column for each stored one
// (`save`, `job`) the caller sees, never for one computed on read, which has no stored value; the
// import drops the column of every computed field the caller sees and names it in `notices`, as
// the store would drop the value anyway.
import { commitChange, ForbiddenError, type TenantDb, ValidationError } from '@erp/db';
import {
  ConflictError,
  dropNumbered,
  type FieldDef,
  type Money,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  type TypePolicy,
  withoutNumberedRequired,
} from '@erp/records';
import { plansOf } from '@erp/records/formula/server';
import { type SchemaView, validateValues } from '@erp/records/model';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

/** The most rows and bytes one import takes. */
export const IMPORT_MAX_ROWS = 5000;
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
/** The most row errors an import answers with. */
export const IMPORT_MAX_ERRORS = 100;
/** The most rows one export holds; `truncated` says when more exist. */
export const EXPORT_MAX_ROWS = 50_000;
const PAGE = 200;
const LIST_SEPARATOR = '|';
/** What joins the file names of an `attachment` cell. */
const FILE_SEPARATOR = ';';
/** What joins the ids of a `multiReference` cell (design part 03, 4.9). */
const REFERENCE_SEPARATOR = ';';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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

function quoted(cell: string): string {
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}
/** One CSV line, without its line end. */
export function csvLine(cells: readonly string[]): string {
  return cells.map(quoted).join(',');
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

interface Column {
  header: string;
  field: FieldDef;
  /** `money` has a second column for the currency. */
  part: 'value' | 'currency';
}

const policyOf = (
  policy: { types: Record<string, TypePolicy>; all?: TypePolicy },
  typeId: string,
): TypePolicy | undefined => policy.types[typeId] ?? policy.all;

/** The fields the caller may see: every field of the type but the hidden ones. */
function visibleFields(type: RecordTypeDef, rule: TypePolicy | undefined): FieldDef[] {
  const hidden = new Set(rule?.hidden ?? []);
  return type.fields.filter((f) => !hidden.has(f.id));
}

/** A field whose value is a formula's (any mode): the file never sets it. */
const isComputed = (field: FieldDef): boolean =>
  field.computed !== undefined && field.computed !== null;

/** The fields of `fields` without those computed on read (mode `read`): they hold no value. */
function storedFields(schema: SchemaView, type: RecordTypeDef, fields: FieldDef[]): FieldDef[] {
  const plans = plansOf(schema).types.get(type.id);
  if (plans === undefined) return fields;
  return fields.filter((f) => plans.computed.get(f.id)?.mode !== 'read');
}

function columnsOf(fields: readonly FieldDef[]): Column[] {
  return fields.flatMap((field): Column[] =>
    field.type === 'money'
      ? [
          { header: field.key, field, part: 'value' },
          { header: `${field.key}_currency`, field, part: 'currency' },
        ]
      : [{ header: field.key, field, part: 'value' }],
  );
}

function isMoney(value: unknown): value is Money {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The key of one file of one field of one record in `FileNames`. */
const fileKey = (recordId: string, fieldId: string, fileId: string): string =>
  `${recordId}/${fieldId}/${fileId}`;
type FileNames = ReadonlyMap<string, string>;

/**
 * The names of the files in the `attachment` values of `rows` (as the store returned them, so
 * without hidden fields), keyed by `fileKey`: only the rows of `tenant.file_objects` claimed by
 * that field of that record of `type`.
 */
async function fileNames(
  db: TenantDb,
  type: RecordTypeDef,
  columns: readonly Column[],
  rows: readonly RecordRow[],
): Promise<FileNames> {
  const fields = columns.filter((c) => c.field.type === 'attachment').map((c) => c.field.id);
  const ids = new Set<string>();
  for (const row of rows) {
    for (const fieldId of fields) {
      const value = row.values[fieldId];
      if (!Array.isArray(value)) continue;
      for (const id of value) if (typeof id === 'string' && UUID.test(id)) ids.add(id);
    }
  }
  if (ids.size === 0) return new Map();
  const found = await db.read((tx) =>
    tx.query<{ id: string; record_id: string; field_id: string; name: string }>(
      `select id::text as id, record_id::text as record_id, field_id::text as field_id, name
         from tenant.file_objects
        where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
          and type_id = $3::uuid and record_id = any($4::uuid[])`,
      [tx.tenantId, [...ids], type.id, rows.map((r) => r.id)],
    ),
  );
  return new Map(found.map((f) => [fileKey(f.record_id, f.field_id, f.id), f.name]));
}

/** The text of one cell of an export. Numbers and booleans are not text: no quote in front. */
function cellOf(column: Column, row: RecordRow, names: FileNames): string {
  const value = row.values[column.field.id];
  if (value === undefined || value === null) return '';
  if (column.field.type === 'attachment') {
    if (!Array.isArray(value)) return '';
    const listed = value.flatMap((id) => {
      const name = typeof id === 'string' ? names.get(fileKey(row.id, column.field.id, id)) : null;
      return name ? [name] : [];
    });
    return neutralise(listed.join(FILE_SEPARATOR));
  }
  if (column.field.type === 'money') {
    if (!isMoney(value)) return '';
    return column.part === 'currency' ? value.currency : String(value.amount);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    const separator = column.field.type === 'multiReference' ? REFERENCE_SEPARATOR : LIST_SEPARATOR;
    return neutralise(value.join(separator));
  }
  return neutralise(String(value));
}

// ---------- export ----------

export const csvProcedures = {
  exportCsv: impl.records.exportCsv.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { store, schema, policy, db, actor } = tenantContext(context);
      // Only the records the caller may export (design part 12, 2.14): `read` and `export` both
      // hold on each. The first page also refuses an unknown or unreadable type, and a type the
      // caller may not export (`FORBIDDEN`).
      let page = await store.list({
        typeId: input.typeId,
        action: 'export',
        ...(input.filter ? { filter: input.filter } : {}),
        ...(input.sort ? { sort: input.sort } : {}),
        limit: PAGE,
      });
      const type = schema.types.find((t) => t.id === input.typeId);
      if (!type) throw new NotFoundError();
      const columns = columnsOf(
        storedFields(schema, type, visibleFields(type, policyOf(policy, type.id))),
      );
      const lines = [csvLine(['id', ...columns.map((c) => c.header)])];
      let count = 0;
      let truncated = false;
      for (;;) {
        const names = await fileNames(db, type, columns, page.rows);
        for (const row of page.rows) {
          if (count >= EXPORT_MAX_ROWS) {
            truncated = true;
            break;
          }
          lines.push(csvLine([row.id, ...columns.map((c) => cellOf(c, row, names))]));
          count += 1;
        }
        if (truncated || page.nextCursor === null) break;
        page = await store.list({
          typeId: input.typeId,
          action: 'export',
          ...(input.filter ? { filter: input.filter } : {}),
          ...(input.sort ? { sort: input.sort } : {}),
          cursor: page.nextCursor,
          limit: PAGE,
        });
      }
      const csv = `${lines.join('\r\n')}\r\n`;
      // The export is recorded (design part 10, 2.27): identifiers and counts only, never record
      // data. A refused export (an unknown or unreadable type, a query over the limits) threw
      // above and records nothing. The procedure stays a read for the read-only billing stage.
      const detail = { typeId: type.id, rows: count, truncated };
      await commitChange(db, {
        actor,
        action: 'records.exported',
        object: { kind: 'type', id: type.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => detail,
        audit: () => detail,
        events: () => [{ topic: 'records.exported', payload: detail }],
      });
      return { csv, rows: count, truncated };
    }),
  ),

  // ---------- import ----------

  importCsv: impl.records.importCsv.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { store, schema, policy } = tenantContext(context);
      const type = schema.types.find((t) => t.id === input.typeId);
      if (!type) throw new NotFoundError();
      const rule = policyOf(policy, type.id);
      const may = (action: 'create' | 'update') => rule?.[action].allow === true;
      // A role that may not write the type at all is refused before the file is read.
      if (input.mode === 'create' ? !may('create') : !may('create') && !may('update')) {
        throw new ForbiddenError();
      }
      if (Buffer.byteLength(input.csv, 'utf8') > IMPORT_MAX_BYTES) {
        throw new ValidationError([{ path: 'csv', code: 'too_large' }]);
      }
      const table = parseCsv(input.csv);
      const header = table[0] ?? [];
      const body = table.slice(1);
      if (body.length > IMPORT_MAX_ROWS) {
        throw new ValidationError([{ path: 'csv', code: 'too_many_rows' }]);
      }

      const found: ImportError[] = [];
      const notices: ImportNotice[] = [];
      let failed = 0;
      const fail = (row: number, field: string | null, message: string) => {
        if (found.length < IMPORT_MAX_ERRORS) found.push({ row, field, message });
      };
      const result = (created: number, updated: number) => ({
        dryRun: input.dryRun,
        rows: body.length,
        created,
        updated,
        failed,
        errors: found,
        ...(notices.length > 0 ? { notices } : {}),
      });

      // The header: only the columns of visible fields. A hidden field is as unknown as any. The
      // column of a visible computed field is dropped and named once in `notices`.
      const visible = visibleFields(type, rule);
      const byHeader = new Map<string, Column>();
      for (const column of columnsOf(visible)) byHeader.set(column.header, column);
      const keyOf = new Map(type.fields.map((f) => [f.id, f.key] as const));
      const seen = new Set<string>();
      let headerBad = false;
      const columns: (Column | 'id' | null)[] = header.map((raw) => {
        const name = raw.trim();
        let ok = true;
        if (seen.has(name)) {
          fail(1, name, 'duplicate_column');
          ok = false;
        }
        seen.add(name);
        const column = name === 'id' ? 'id' : byHeader.get(name);
        if (column === undefined) {
          fail(1, name, 'unknown_column');
          ok = false;
        }
        if (!ok) headerBad = true;
        if (ok && column !== undefined && column !== 'id' && isComputed(column.field)) {
          if (!notices.some((n) => n.field === column.field.key)) {
            notices.push({ field: column.field.key, code: 'computed' });
          }
          return null;
        }
        return ok ? (column ?? null) : null;
      });
      if (headerBad) return { ...result(0, 0), failed: 1 };

      const locked = new Set([...(rule?.hidden ?? []), ...(rule?.readonly ?? [])]);
      let created = 0;
      let updated = 0;
      for (const [index, cells] of body.entries()) {
        const rowNumber = index + 2;
        if (cells.every((c) => c.trim() === '')) continue;
        const parsed = readRow(columns, cells, keyOf);
        if (parsed.errors.length > 0) {
          failed += 1;
          for (const e of parsed.errors) fail(rowNumber, e.field, e.message);
          continue;
        }
        const { id, values } = parsed;
        try {
          // `upsert` updates the readable record with that id and creates it otherwise.
          const existing =
            input.mode === 'upsert' && id !== undefined ? await store.get(type.id, id) : null;
          if (input.dryRun) {
            dryCheck(type, rule, locked, existing !== null, id, values);
          } else if (existing) {
            await store.update(type.id, existing.id, {
              expectedVersion: existing.version,
              values,
            });
          } else {
            await store.create(type.id, { ...(id !== undefined ? { id } : {}), values });
          }
          if (existing) updated += 1;
          else created += 1;
        } catch (error) {
          failed += 1;
          for (const e of rowErrors(error, keyOf)) fail(rowNumber, e.field, e.message);
        }
      }
      return result(created, updated);
    }),
  ),
};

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

type Cell = { field: string | null; message: string };
type Values = Record<string, string | number | boolean | Money | string[] | null>;

/** The values of one data row, keyed by field id, or what is wrong with its cells. */
function readRow(
  columns: readonly (Column | 'id' | null)[],
  cells: readonly string[],
  keyOf: ReadonlyMap<string, string>,
): { id: string | undefined; values: Values; errors: Cell[] } {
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

/** What the store reports for a row, as import errors. */
function rowErrors(error: unknown, keyOf: ReadonlyMap<string, string>): Cell[] {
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

/**
 * What a dry run can tell without writing: the permissions that do not depend on a record, and
 * the validation of the values exactly as the store applies it (locked fields dropped first, and
 * the value of a field with `autoNumber`, which the store gives and never requires of the caller:
 * records.md §6.8). Conditions on a record (own records only) are judged by the store on the real
 * run.
 */
export function dryCheck(
  type: RecordTypeDef,
  rule: TypePolicy | undefined,
  locked: ReadonlySet<string>,
  exists: boolean,
  id: string | undefined,
  values: Values,
): void {
  const action = exists ? 'update' : 'create';
  if (rule?.[action].allow !== true) throw new ForbiddenError();
  const open = dropNumbered(
    type,
    Object.fromEntries(Object.entries(values).filter(([f]) => !locked.has(f))),
  );
  const { issues } = validateValues(exists ? type : withoutNumberedRequired(type), open, action);
  if (issues.length > 0) throw new ValidationError(issues);
  if (!exists && id !== undefined && !UUID.test(id)) {
    throw new ValidationError([{ path: 'id', code: 'invalid_id' }]);
  }
}
