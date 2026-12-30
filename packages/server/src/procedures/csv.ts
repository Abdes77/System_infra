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
// A `legalEntity` cell is the legal entity's code in an export, because people read it; a file read
// in may hold the code or the id (design part 14, 4.5).
// `records.importStart` takes a file of up to `import.rows` rows for the job `records.import`
// (design part 6, 2.11): the same checks as `importCsv`, then the import, its rows in chunks of 500
// (each row with the command id its write will claim) and the job's event in one `commitChange`.
// `importStatus` and `importCancel` answer only the importer; a field hidden from them since is not
// named in the row errors. The pieces both imports and the job
// share (parser, header, rows, the write of one row) are in `csv-import.ts`; starting and
// cancelling an import, also for server code that has rows instead of a file, is
// `../imports/start.ts`.
// `importCsv` writes row by row without command ids, so a type that starts to move (records.md
// §6.1) after a row of the call was written ends the loop: the call answers 200 and names the rows
// it did not write `record_type_moving`. Before the first write the error goes on (503, and the
// whole file may be sent again).
// Each export writes the audit action and event `records.exported` `{ typeId, rows, truncated }`
// (design part 10, 2.27).
// Computed fields (docs/design/part-07.md 2.21, 2.25): the export has a column for each stored one
// (`save`, `job`) the caller sees, never for one computed on read, which has no stored value; the
// import drops the column of every computed field the caller sees and names it in `notices`, as
// the store would drop the value anyway.
// The export reads on the tenant's reporting copy when one is configured and usable (design part
// 32, 2.14): through a second record store built with exactly the request store's dependencies but
// its `db`, so hidden fields and the read condition apply as on the database itself; its `asOf`
// is the earliest `tx.asOf` of its transactions. It is recorded with the request's own handle, and
// the import writes through the request's store.
// A configuration published while `importCsv` writes (review G of chain F, G8): the request's store
// knows the schema of its start, and the jobs of the publish pass each record once, so a row written
// with the old schema after them would have no computed value and no unique key. So every write of
// the import asks for the published version first, in its own transaction, with a lock a publish
// waits for (`onVersion`). When it moved, that row's write rolls back, the access is built again,
// the header is read with it, and the same row is written once more. When the file no longer fits
// (its type, a column or the right is gone), the rows written stay, no further row is written, and
// the report names the first row that was left out with `schema_changed`; the rows left out count
// as failed.
import { holdPublishedVersion } from '@erp/config/server';
import {
  commitChange,
  ForbiddenError,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import {
  createRecordStore,
  type FieldDef,
  type ListQuery,
  type Money,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  RecordTypeMovingError,
} from '@erp/records';
import { entitiesIn } from '@erp/records/entities';
import { plansOf } from '@erp/records/formula/server';
import type { SchemaView } from '@erp/records/model';
import { cancelImport, prepareImport, writeImport } from '../imports/start.ts';
import { limitsMode, over } from '../limits/mode.ts';
import { checkQuota } from '../limits/quota.ts';
import { type StoreDeps, type TenantContext, tenantContext } from '../middleware/context.ts';
import { stillPreparing, trackingAsOf } from '../reporting-as-of.ts';
import { impl } from './base.ts';
import {
  type Column,
  columnsOf,
  dryRowOf,
  fieldKeys,
  type HeaderColumn,
  IMPORT_INLINE_MAX_ROWS,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ERRORS,
  IMPORT_MAX_ROWS,
  type ImportError,
  type ImportMode,
  type ImportNotice,
  importEntities,
  isBlankRow,
  LIST_SEPARATOR,
  lockedFields,
  mayImport,
  neutralise,
  parseCsv,
  policyOf,
  RECORDS_IMPORT_JOB,
  REFERENCE_SEPARATOR,
  readHeader,
  readRow,
  resolveEntities,
  rowErrors,
  rowsToCreate,
  UUID,
  visibleFields,
  writeRow,
} from './csv-import.ts';
import { mapped } from './records.ts';

// The shared pieces keep their old place for the callers of this file.
export {
  dryCheck,
  IMPORT_INLINE_MAX_ROWS,
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ERRORS,
  IMPORT_MAX_ROWS,
  type ImportError,
  type ImportNotice,
  neutralise,
  parseCsv,
  restore,
} from './csv-import.ts';

/** The most rows one export holds; `truncated` says when more exist. */
export const EXPORT_MAX_ROWS = 50_000;
const PAGE = 200;
/** What joins the file names of an `attachment` cell. */
const FILE_SEPARATOR = ';';

// ---------- format ----------

function quoted(cell: string): string {
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}
/** One CSV line, without its line end. */
export function csvLine(cells: readonly string[]): string {
  return cells.map(quoted).join(',');
}

// ---------- columns ----------

/** The fields of `fields` without those computed on read (mode `read`): they hold no value. */
function storedFields(schema: SchemaView, type: RecordTypeDef, fields: FieldDef[]): FieldDef[] {
  const plans = plansOf(schema).types.get(type.id);
  if (plans === undefined) return fields;
  return fields.filter((f) => plans.computed.get(f.id)?.mode !== 'read');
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

type EntityCodes = ReadonlyMap<string, string>;

/**
 * The codes of the entities in the `legalEntity` values of `rows` (as the store returned them, so
 * without hidden fields), by id, archived ones too: one read of the tenant's own legal entities.
 */
async function entityCodes(
  db: TenantDb,
  columns: readonly Column[],
  rows: readonly RecordRow[],
): Promise<EntityCodes> {
  const fields = columns.filter((c) => c.field.type === 'legalEntity').map((c) => c.field.id);
  const ids = rows.flatMap((row) =>
    fields.flatMap((fieldId) => {
      const value = row.values[fieldId];
      return typeof value === 'string' ? [value] : [];
    }),
  );
  if (ids.length === 0) return new Map();
  const found = await db.read((tx) => entitiesIn(tx, ids));
  return new Map([...found].map(([id, entity]) => [id, entity.code]));
}

/** The text of one cell of an export. Numbers and booleans are not text: no quote in front. */
function cellOf(column: Column, row: RecordRow, names: FileNames, codes: EntityCodes): string {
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
  // An id that names no legal entity of the tenant stays as it is.
  if (column.field.type === 'legalEntity') {
    return neutralise(codes.get(String(value)) ?? String(value));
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

/** What one export read: the file, its rows and the type. */
interface ExportRead {
  csv: string;
  rows: number;
  truncated: boolean;
  type: RecordTypeDef;
}

/** The file of an export, read page by page through `store` and `db` (one handle, one store). */
async function readExport(
  { schema, policy }: Pick<TenantContext, 'schema' | 'policy'>,
  input: Pick<ListQuery, 'typeId' | 'filter' | 'sort'>,
  store: RecordStore,
  db: TenantDb,
): Promise<ExportRead> {
  // Only the records the caller may export (design part 12, 2.14): `read` and `export` both hold
  // on each. The first page also refuses an unknown or unreadable type, and a type the caller may
  // not export (`FORBIDDEN`).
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
    const codes = await entityCodes(db, columns, page.rows);
    for (const row of page.rows) {
      if (count >= EXPORT_MAX_ROWS) {
        truncated = true;
        break;
      }
      lines.push(csvLine([row.id, ...columns.map((c) => cellOf(c, row, names, codes))]));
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
  return { csv: `${lines.join('\r\n')}\r\n`, rows: count, truncated, type };
}

export const csvProcedures = {
  exportCsv: impl.records.exportCsv.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const { store, storeDeps, db, actor } = ctx;
      // The request's own store on the database itself, whose data reaches up to now.
      const fromDatabase = async (): Promise<ExportRead & { asOf: Date }> => {
        const asOf = new Date();
        return { ...(await readExport(ctx, input, store, db)), asOf };
      };
      const fromCopy = async (deps: StoreDeps): Promise<ExportRead & { asOf: Date }> => {
        const startedAt = new Date();
        const copy = trackingAsOf(getTenantDb(db.tenantId, undefined, { copy: 'reporting' }));
        const copyStore = createRecordStore({ ...deps, db: copy.db });
        const read = await readExport(ctx, input, copyStore, copy.db);
        return { ...read, asOf: copy.earliest() ?? startedAt };
      };
      // A context without the deps (one not made by `withAccess`) has nothing to build a second
      // store from: it reads as before the copy. When the copy says "still being prepared", the
      // database itself decides: it gives the file, or the same refusal.
      const read = storeDeps
        ? await fromCopy(storeDeps).catch((e: unknown) => {
            if (stillPreparing(e)) return fromDatabase();
            throw e;
          })
        : await fromDatabase();
      const { csv, rows, truncated, type, asOf } = read;
      // The export is recorded (design part 10, 2.27): identifiers and counts only, never record
      // data. A refused export (an unknown or unreadable type, a query over the limits) threw
      // above and records nothing. The procedure stays a read for the read-only billing stage.
      // Written with the request's own handle: a reporting handle never writes.
      const detail = { typeId: type.id, rows, truncated };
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
      return { csv, rows, truncated, asOf: asOf.toISOString() };
    }),
  ),

  // ---------- import ----------

  importCsv: impl.records.importCsv.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const { store } = ctx;
      const { type, rule, header, body } = openImport(ctx, input.typeId, input.mode, input.csv);
      if (body.length > IMPORT_MAX_ROWS) {
        throw new ValidationError([{ path: 'csv', code: 'too_many_rows' }]);
      }
      // More rows than the request writes belong to `importStart` (design part 6, 2.11).
      if (!input.dryRun && body.length > IMPORT_INLINE_MAX_ROWS) await inlineLimit(ctx);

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
      const { columns, errors: refused, notices: dropped } = readHeader(type, rule, header);
      notices.push(...dropped);
      if (refused.length > 0) {
        for (const e of refused) fail(e.row, e.field, e.message);
        return { ...result(0, 0), failed: 1 };
      }
      // The quota of records, by the rows that would create one (no bypass of `importStart`).
      if (!input.dryRun) {
        await recordQuota(ctx, await rowsToCreate(store, type.id, input.mode, columns, body));
      }

      /** What the rows are read and written with, by the schema and the rights of `access`. */
      const writerOf = async (
        access: TenantContext,
        now: Pick<ReturnType<typeof importTarget>, 'type' | 'rule'>,
        cols: HeaderColumn[],
      ) => {
        const locked = lockedFields(now.rule);
        const { store: plain, storeDeps, configVersion } = access;
        return {
          store:
            input.dryRun || !ctx.freshAccess || !storeDeps
              ? plain
              : createRecordStore({
                  ...storeDeps,
                  db: ctx.db,
                  beforeWrite: onVersion(configVersion),
                }),
          type: now.type,
          columns: cols,
          keyOf: fieldKeys(now.type),
          locked,
          entities: await importEntities(ctx.db, now.type, cols, locked, input.dryRun),
        };
      };
      let writer = await writerOf(ctx, { type, rule }, columns);
      const dry = input.dryRun
        ? dryRowOf(ctx, type, rule, writer.locked, writer.entities)
        : undefined;
      /** Reads and writes one row, with `writer`; throws `ConfigMoved` when another one is due. */
      const importRow = async (rowNumber: number, cells: string[]): Promise<void> => {
        const { store: rows, keyOf, locked, entities } = writer;
        const parsed = resolveEntities(
          readRow(writer.columns, cells, keyOf),
          writer.columns,
          entities,
          locked,
          keyOf,
        );
        if (parsed.errors.length > 0) {
          failed += 1;
          for (const e of parsed.errors) fail(rowNumber, e.field, e.message);
          return;
        }
        try {
          const done = await writeRow(rows, writer.type, input.mode, parsed, { dry });
          if (done === 'updated') updated += 1;
          else if (done === 'created') created += 1;
        } catch (error) {
          // A move is no fault of the row: the loop decides, before the row is counted.
          if (error instanceof ConfigMoved || error instanceof RecordTypeMovingError) throw error;
          failed += 1;
          for (const e of rowErrors(error, keyOf)) fail(rowNumber, e.field, e.message);
        }
      };
      /**
       * The row whose write found another configuration, by the one published now; null once it was
       * written or refused, else the import stops: the file no longer fits (`field`: the first
       * column that is gone), or publishes kept coming.
       */
      const again = async (
        freshAccess: NonNullable<TenantContext['freshAccess']>,
        rowNumber: number,
        cells: string[],
      ): Promise<{ field: string | null } | null> => {
        for (let turn = 0; turn < MOVES_MAX; turn += 1) {
          const access = tenantContext(await freshAccess());
          const next = columnsNow(access, input.typeId, input.mode, header);
          if (!next.fits) return { field: next.field };
          writer = await writerOf(access, next, next.columns);
          try {
            await importRow(rowNumber, cells);
            return null;
          } catch (error) {
            if (!(error instanceof ConfigMoved)) throw error;
          }
        }
        return { field: null };
      };
      let created = 0;
      let updated = 0;
      /**
       * Makes room in a full list of errors for the reason the import stopped: the rows before
       * must not keep it out.
       */
      const roomForTheReason = () => {
        found.length = Math.min(found.length, IMPORT_MAX_ERRORS - 1);
      };
      for (const [index, cells] of body.entries()) {
        const rowNumber = index + 2;
        if (isBlankRow(cells)) continue;
        try {
          try {
            await importRow(rowNumber, cells);
            continue;
          } catch (error) {
            if (!(error instanceof ConfigMoved) || !ctx.freshAccess) throw error;
          }
          const stopped = await again(ctx.freshAccess, rowNumber, cells);
          if (stopped === null) continue;
          roomForTheReason();
          fail(rowNumber, stopped.field, 'schema_changed');
          failed += body.slice(index).filter((row) => !isBlankRow(row)).length;
        } catch (error) {
          // With rows of this call written, the 503's "send it again" would write them twice.
          if (!(error instanceof RecordTypeMovingError) || created + updated === 0) throw error;
          roomForTheReason();
          for (const [at, left] of body.entries()) {
            if (at < index || isBlankRow(left)) continue;
            failed += 1;
            fail(at + 2, null, 'record_type_moving');
          }
        }
        break;
      }
      return result(created, updated);
    }),
  ),

  // ---------- import as a job (design part 6, 2.11 and 4.2) ----------

  importStart: impl.records.importStart.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const { header, body } = openImport(ctx, input.typeId, input.mode, input.csv);
      const prepared = await prepareImport(ctx, ctx.limits, {
        typeId: input.typeId,
        mode: input.mode,
        header,
        body,
      });
      await recordQuota(ctx, prepared.creates);

      const importId = newId();
      await commitChange(ctx.db, {
        actor: ctx.actor,
        action: 'import.start',
        object: { kind: 'import', id: importId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await writeImport(tx, prepared, {
            importId,
            createdBy: ctx.user.id,
            // A support session's import: the job writes its rows with the staff id too.
            staffId: ctx.actor.staffId ?? null,
          });
          return null;
        },
        // Ids and counts only: the cells are personal data.
        audit: () => ({
          importId,
          typeId: prepared.typeId,
          mode: prepared.mode,
          rows: body.length,
        }),
        events: () => [jobEvent(RECORDS_IMPORT_JOB, { importId })],
      });
      return { importId, rows: body.length };
    }),
  ),

  importStatus: impl.records.importStatus.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const row = await ownImport(ctx, input.importId);
      return {
        status: row.status,
        rows: row.rows,
        done: row.next_row,
        created: row.created,
        updated: row.updated,
        failed: row.failed,
        errors: shownErrors(ctx, row),
        finishedAt: row.finished_at === null ? null : new Date(row.finished_at).toISOString(),
      };
    }),
  ),

  importCancel: impl.records.importCancel.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const row = await ownImport(ctx, input.importId);
      // A finished import keeps its status.
      if (!ACTIVE.has(row.status)) return { status: row.status };
      const status = await commitChange(ctx.db, {
        actor: ctx.actor,
        action: 'import.cancel',
        object: { kind: 'import', id: row.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx): Promise<ImportStatus> => {
          const [now] = await tx.query<{ status: ImportStatus }>(
            `select status from tenant.imports
              where tenant_id = $1::uuid and id = $2::uuid and created_by = $3::uuid for update`,
            [tx.tenantId, row.id, ctx.user.id],
          );
          if (!now) throw new NotFoundError();
          // Locked and unfinished: a finished import keeps its status.
          return (await cancelImport(tx, row.id)) ? 'cancelled' : now.status;
        },
        audit: (done) => ({ importId: row.id, typeId: row.type_id, status: done }),
        events: (done) => [
          { topic: 'records.import.cancel', payload: { importId: row.id, status: done } },
        ],
      });
      return { status };
    }),
  ),
};

type ImportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
/** The states of an import that is not finished. */
const ACTIVE: ReadonlySet<string> = new Set(['queued', 'running']);

/** How often one row of `importCsv` is tried again because the configuration moved once more. */
const MOVES_MAX = 5;

/** Rolls back a write of `importCsv` judged by a configuration that is no longer the published one. */
class ConfigMoved extends Error {
  constructor() {
    super('another configuration was published');
    this.name = 'ConfigMoved';
  }
}

/**
 * The first statement of each write of `importCsv`: `version` is still the published one, else
 * `ConfigMoved`. A publish that comes now waits until the write has committed, so its jobs find the
 * record; it gets its turn before the next row, however many imports run (`holdPublishedVersion`).
 */
function onVersion(version: number): (tx: TenantWriteTx) => Promise<void> {
  return async (tx) => {
    if (((await holdPublishedVersion(tx)) ?? 0) !== version) throw new ConfigMoved();
  };
}

/** The type of an import and the caller's rule on it; refused when they may not write it at all. */
function importTarget(ctx: TenantContext, typeId: string, mode: ImportMode) {
  const type: RecordTypeDef | undefined = ctx.schema.types.find((t) => t.id === typeId);
  if (!type) throw new NotFoundError();
  const rule = policyOf(ctx.policy, type.id);
  if (!mayImport(rule, mode)) throw new ForbiddenError();
  return { type, rule };
}

/**
 * The file's columns by the configuration published now, or that the file no longer fits it: the
 * type or the right to write it is gone, or a column's field (`field`: the first such column).
 */
function columnsNow(ctx: TenantContext, typeId: string, mode: ImportMode, header: string[]) {
  try {
    const target = importTarget(ctx, typeId, mode);
    const { columns, errors } = readHeader(target.type, target.rule, header);
    const [first] = errors;
    if (first) return { fits: false as const, field: first.field };
    return { fits: true as const, ...target, columns };
  } catch (error) {
    if (!(error instanceof NotFoundError || error instanceof ForbiddenError)) throw error;
    return { fits: false as const, field: null };
  }
}

/**
 * The checks every import makes before its rows: the type exists, the role may write it at all
 * (refused before the file is read), the size; then the file is parsed into its header and rows.
 */
function openImport(ctx: TenantContext, typeId: string, mode: ImportMode, csv: string) {
  const { type, rule } = importTarget(ctx, typeId, mode);
  if (Buffer.byteLength(csv, 'utf8') > IMPORT_MAX_BYTES) {
    throw new ValidationError([{ path: 'csv', code: 'too_large' }]);
  }
  const table = parseCsv(csv);
  return { type, rule, header: table[0] ?? [], body: table.slice(1) };
}

/** A file of more rows than the request writes: refused in `enforce`, counted in `observe`. */
async function inlineLimit(ctx: TenantContext): Promise<void> {
  if (limitsMode(ctx.limits) === 'enforce') {
    throw new ValidationError([{ path: 'csv', code: 'use_import_start' }]);
  }
  if (ctx.usage) void over({ usage: ctx.usage, tenantId: ctx.tenant.id }, 'import.inline');
  else await over({ tenantId: ctx.tenant.id }, 'import.inline');
}

/** The quota `records.count` for `rows` new records; nothing to check when none is created. */
async function recordQuota(ctx: TenantContext, rows: number): Promise<void> {
  if (rows <= 0) return;
  await checkQuota(
    { tenantId: ctx.tenant.id, limits: ctx.limits, usage: ctx.usage },
    'records.count',
    rows,
  );
}

type ImportRow = {
  id: string;
  type_id: string;
  status: ImportStatus;
  rows: number;
  next_row: number;
  created: number;
  updated: number;
  failed: number;
  errors: unknown;
  finished_at: Date | string | null;
};

/**
 * The row errors of an import for the importer as they are now: only a field they may see is named,
 * by its key, its id, a path into it or a column of it, and the record id. Any other name is cut,
 * also one of no field today: it may be of a field that was hidden from them and is deleted since.
 * The row and its code stay.
 */
function shownErrors(ctx: TenantContext, row: ImportRow): ImportError[] {
  const errors = Array.isArray(row.errors) ? (row.errors as ImportError[]) : [];
  const type = ctx.schema.types.find((t) => t.id === row.type_id);
  const rule = policyOf(ctx.policy, row.type_id);
  // No field is named without a policy for the type, or once the type is gone.
  const visible = type && rule ? visibleFields(type, rule) : [];
  const names = new Set([
    'id',
    ...visible.flatMap((f) => [f.id, f.key]),
    ...columnsOf(visible).map((c) => c.header),
  ]);
  return errors.map((e) =>
    e.field === null || names.has(e.field.split('.', 1)[0] as string) ? e : { ...e, field: null },
  );
}

/** The caller's own import of the tenant; anything else (another user's, unknown) is not found. */
async function ownImport(ctx: TenantContext, importId: string): Promise<ImportRow> {
  const id = importId.toLowerCase();
  if (!UUID.test(id)) throw new NotFoundError();
  const [row] = await ctx.db.read((tx) =>
    tx.query<ImportRow>(
      `select id::text as id, type_id::text as type_id, status, rows, next_row, created,
              updated, failed, errors, finished_at
         from tenant.imports
        where tenant_id = $1::uuid and id = $2::uuid and created_by = $3::uuid`,
      [tx.tenantId, id, ctx.user.id],
    ),
  );
  if (!row) throw new NotFoundError();
  return row;
}
