// The job `records.import` (docs/design/part-06.md 2.11 and 4.2, "Jobs"; step T06CS06): writes the
// rows of an import that `records.importStart` stored, on the `bulk` queue, one slice a run, with
// exactly the importer's present rights.
//
// Each run: reads the import; when there is none, or it is `done`, `failed` or `cancelled`, the
// job ends; pauses with `again` while the tenant's billing stage is `restricted` or `shut`, writing
// nothing; builds the importer's record store with `recipientAccess` (the roles they hold now,
// the code a request of theirs runs; null when they are no member any more or the tenant is not
// active: the import ends `failed`); checks the type and the header again as `importCsv` does; then writes the
// next rows (at most `BULK_BATCH_ROWS`, for at most `SLICE_MS`) through the shared row function of
// `../procedures/csv-import.ts`, each with the command id `importStart` stored in its chunk.
//
// Every row exactly once, without a marker table: a row's write claims its command id in
// `tenant.command_log` in the write's own transaction (records.md §6.14). At the start of each
// slice the run reads which command ids of the slice are already in the log and skips those rows
// as written, so a crash between a row's commit and the progress commit writes nothing twice, and
// the last slice counts `created` and `updated` from the log rows of the import's ids (by action),
// so no row is counted twice either.
//
// An import with a match field (docs/design/part-09.md 2.44) finds the record of each row by that
// field, judged again by `matchFieldOf` with the importer's rights of now. A row whose record
// already holds its values writes nothing and claims nothing, so a run that starts over judges it
// again. That is wrong for one case only: a later row of the same match value was written in the
// meantime, and the earlier row would now write its older values over it. So a row whose match
// value a later row of the slice has already claimed is checked, never written (`overtaken`); an
// error only the store's write finds is then not told again.
//
// The version of a line (docs/design/part-40-changes.md, D10): a stored line may carry `version`,
// the version of its record the row was decided on. The row is then written at that version, which
// the store merges or refuses (`conflict`, records.md §6.9), and never creates a record: one that
// is gone or not readable is `not_found`. A version on a line without an id, on a blank line, in an
// import that is not `upsert` or in one with a match field (the record found by the field need not
// be the one the row was decided on), or one that is no whole number of 1 or more, is `invalid_row`;
// one above 2,147,483,647, more than a record's version can be, is `out_of_range`. A line with any
// other member is `invalid_row` too: a misspelt `version` must not become a write without one.
// `importStart` writes no version and its input knows none; only a later module of the server that
// stores its own lines may, nothing outside the server.
//
// The quota `records.count` (docs/design/part-06.md 2.12). `importStart` compares the use measured
// last (at most 15 minutes old) with its own rows and reserves nothing, so several starts can pass
// that do not fit together. So each slice asks again, with the records counted now, before it writes:
// where the rest of the slice does not fit, what fits is still taken, and the first row after it that
// would create a record ends the import `failed` with `quota_exceeded`, with the place it stood at and
// the counts of what was written. Rows before it that change a record go on. Slices of one tenant run
// one at a time (queue `bulk`), so an import passes the limit by no more than what others write during
// one slice. Under a limit that is held against the records of the moment (docs/design/part-42.md 4.4)
// each record is asked for too (`needImportRoom`), so what others write during the slice counts at once. It is asked where a record would be made, after all that refuses a row or makes it wait. A
// row before one that is written already was refused by an earlier run that was cut off: the store
// judges it again; under such a small limit it is asked for too, and left out alone when there is no
// room. The time of the count is not the slice's. Without the limit nothing is counted; limits that only observe count `over.records.count`.
//
// Commits: `ctx.commit` records the event done with its first write, and a continuation queued
// with `again` keeps the same event and would then be skipped. So every write of an unfinished
// import, `queued` -> `running` and the progress, goes through `commitChange(ctx.db, …)`, and only
// the commit that ends the import, `done` with the counts or `failed`, uses `ctx.commit`. The
// progress commit stores `next_row`, `failed` and `errors` only when `next_row` is still what the
// slice started from and the import is still active, so a cancel, or a second run of the same
// import, is never overwritten and no failed row is counted twice. The commit that ends the import
// has the same condition. A run that finds it broken was overtaken (`Overtaken`): it stood still past
// its job's expiry and the queue gave the job to another worker. It writes nothing and, while the
// import goes on, answers `again`: a run that ends is recorded done for the event, which would skip
// the other run's continuation and leave the import `running` for ever. Every terminal commit deletes
// the import's chunks: the raw cells are kept no longer than the import runs.
import {
  type BillingStageName,
  type Change,
  commitChange,
  type Json,
  platformApi,
  type TenantDb,
  type TenantWriteTx,
  TransactionTimeoutError,
} from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { type FieldDef, type Literal, QueryLimitError } from '@erp/records';
import type { SchemaView } from '@erp/records/model';
import { BULK_BATCH_ROWS, SLICE_MS } from '../limits/bulk.ts';
import {
  type QuotaUsageCache,
  quotaLimit,
  quotaRefusal,
  RECORDS_COUNT,
  usageNow,
} from '../limits/quota.ts';
import { liveRecordsOf } from '../limits/record-count.ts';
import { isRecordsFull, needImportRoom } from '../limits/record-room.ts';
import { tenantAllowance } from '../middleware/allowance.ts';
import { recipientAccess } from '../notifications/recipient.ts';
import {
  type DryRow,
  dryRowOf,
  fieldKeys,
  type HeaderColumn,
  IMPORT_MAX_ERRORS,
  type ImportError,
  type ImportMode,
  importEntities,
  isBlankRow,
  lockedFields,
  matchFieldOf,
  matchValueOf,
  mayImport,
  policyOf,
  RECORDS_IMPORT_JOB,
  readHeader,
  readRow,
  resolveEntities,
  rowErrors,
  rowsToCreate,
  UUID,
  writeCommandRow,
  writeRow,
} from '../procedures/csv-import.ts';
import { countRecords } from '../usage-sweep.ts';

export { RECORDS_IMPORT_JOB };
/** The topic `importStart` queues the job with (`jobEvent`). */
export const RECORDS_IMPORT_TOPIC = `job.${RECORDS_IMPORT_JOB}`;
/** How long an import waits while its tenant cannot write (billing stage `restricted`, `shut`). */
export const RECORDS_IMPORT_PAUSE_SECONDS = 900;

export interface RecordsImportOptions {
  /** The work of one run in milliseconds; default `SLICE_MS`. */
  sliceMs?: number;
  /** The most rows of one run; default `BULK_BATCH_ROWS`. */
  batchRows?: number;
  /** The clock the slice is measured with, in milliseconds; default `Date.now`. */
  clock?: () => number;
  /** The tenant's billing stage; default `platformApi().billing_stage`. */
  stageOf?: (tenantId: string) => Promise<BillingStageName>;
}

type ImportStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';
const ACTIVE: ReadonlySet<string> = new Set(['queued', 'running']);

type ImportRow = {
  id: string;
  type_id: string;
  mode: ImportMode;
  status: ImportStatus;
  header: unknown;
  rows: number;
  next_row: number;
  failed: number;
  errors: unknown;
  created_by: string;
  /** The staff member of the support session that started the import; null without one. */
  started_by_staff: string | null;
  match_field_id: string | null;
};

/**
 * One stored data row: its number in the file's body (0-based), its command id and cells, and the
 * version of the record the row was decided on, when the module that stored the line gave one
 * (`importStart` never does).
 */
interface Line {
  index: number;
  commandId: string | null;
  cells: string[] | null;
  version?: number | undefined;
}

/** The import an event names: `{ importId }`, a lower-case UUID; null for anything else. */
function importIdOf(ctx: JobContext): string | null {
  const payload = ctx.event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { importId } = payload as Record<string, unknown>;
  return typeof importId === 'string' && UUID.test(importId) ? importId : null;
}

async function readImport(db: TenantDb, importId: string): Promise<ImportRow | null> {
  const [row] = await db.read((tx) =>
    tx.query<ImportRow>(
      `select id::text as id, type_id::text as type_id, mode, status, header, rows, next_row,
              failed, errors, created_by::text as created_by,
              started_by_staff::text as started_by_staff,
              match_field_id::text as match_field_id
         from tenant.imports
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, importId],
    ),
  );
  return row ?? null;
}

const errorsOf = (value: unknown): ImportError[] =>
  Array.isArray(value) ? (value as ImportError[]) : [];

const headerOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.map((c) => (typeof c === 'string' ? c : String(c))) : [];

const LINE_MEMBERS: readonly string[] = ['commandId', 'cells', 'version'];

/**
 * A stored line: `{ commandId, cells }` as `importStart` writes it, or with a `version` as well (a
 * later module of the server). A command id or cells of another shape are kept null. A `version`
 * that is present (null too) and no whole number of 1 or more makes the line unreadable: its cells
 * are null, and its command id is kept, because `commandIdsOf` counts with it. So does a member
 * that is none of the three: nobody here knows what it was to say.
 */
function lineOf(index: number, value: unknown): Line {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const commandId = typeof v.commandId === 'string' && UUID.test(v.commandId) ? v.commandId : null;
  const cells =
    Array.isArray(v.cells) && v.cells.every((c) => typeof c === 'string')
      ? (v.cells as string[])
      : null;
  const { version: given } = v;
  const version =
    typeof given === 'number' && Number.isSafeInteger(given) && given >= 1 ? given : undefined;
  const readable =
    (given === undefined || version !== undefined) &&
    Object.keys(v).every((member) => LINE_MEMBERS.includes(member));
  return { index, commandId, cells: readable ? cells : null, version };
}

/** The stored rows `from` to `from + count - 1` of the import, in order. */
async function readLines(
  db: TenantDb,
  importId: string,
  from: number,
  count: number,
): Promise<Line[]> {
  const chunks = await db.read((tx) =>
    tx.query<{ first_row: number; lines: unknown }>(
      `select first_row, lines from tenant.import_chunks
        where tenant_id = $1::uuid and import_id = $2::uuid
          and first_row < $3::int + $4::int and first_row + jsonb_array_length(lines) > $3::int
        order by seq`,
      [tx.tenantId, importId, from, count],
    ),
  );
  const lines: Line[] = [];
  for (const chunk of chunks) {
    const stored = Array.isArray(chunk.lines) ? chunk.lines : [];
    for (const [at, value] of stored.entries()) {
      const index = chunk.first_row + at;
      if (index >= from && index < from + count) lines.push(lineOf(index, value));
    }
  }
  return lines.sort((a, b) => a.index - b.index);
}

/** The command ids of `ids` that are in the tenant's command log: rows written before. */
async function claimedIds(db: TenantDb, ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db.read((tx) =>
    tx.query<{ command_id: string }>(
      `select command_id::text as command_id from tenant.command_log
        where tenant_id = $1::uuid and command_id = any($2::uuid[])`,
      [tx.tenantId, ids],
    ),
  );
  return new Set(rows.map((r) => r.command_id));
}

/** The rows of `lines` by the stored form of their match value; a row without one is in none. */
function linesByMatch(
  lines: readonly Line[],
  columns: readonly HeaderColumn[],
  match: FieldDef,
): Map<Literal, Line[]> {
  const byValue = new Map<Literal, Line[]>();
  for (const line of lines) {
    const value = line.cells ? matchValueOf(columns, match, line.cells) : null;
    if (value === null) continue;
    const same = byValue.get(value);
    if (same) same.push(line);
    else byValue.set(value, [line]);
  }
  return byValue;
}

/** All command ids of the import's chunks, read in the transaction that ends it. */
async function commandIdsOf(tx: TenantWriteTx, importId: string): Promise<string[]> {
  const chunks = await tx.query<{ lines: unknown }>(
    `select lines from tenant.import_chunks
      where tenant_id = $1::uuid and import_id = $2::uuid`,
    [tx.tenantId, importId],
  );
  const ids: string[] = [];
  for (const chunk of chunks) {
    for (const value of Array.isArray(chunk.lines) ? chunk.lines : []) {
      const { commandId } = lineOf(0, value);
      if (commandId) ids.push(commandId);
    }
  }
  return ids;
}

const deleteChunks = (tx: TenantWriteTx, importId: string) =>
  tx.query('delete from tenant.import_chunks where tenant_id = $1::uuid and import_id = $2::uuid', [
    tx.tenantId,
    importId,
  ]);

/** How many records the rows of the import made and changed, by their claims in the command log. */
async function writtenCounts(
  tx: TenantWriteTx,
  importId: string,
): Promise<{ created: number; updated: number }> {
  const counts = await tx.query<{ action: string; n: number }>(
    `select action, count(*)::int as n from tenant.command_log
      where tenant_id = $1::uuid and command_id = any($2::uuid[])
      group by action`,
    [tx.tenantId, await commandIdsOf(tx, importId)],
  );
  const count = (action: string) => counts.find((c) => c.action === action)?.n ?? 0;
  return { created: count('record.create'), updated: count('record.update') };
}

/** Thrown instead of creating a record the workspace has no room for. */
class NoRoom extends Error {
  constructor() {
    super('records.import: the limit of records is reached');
    this.name = 'NoRoom';
  }
}

/** Thrown inside a commit, which rolls back: the import ended or moved on without this run. */
class Overtaken extends Error {
  constructor() {
    super('records.import: another run is ahead, or the import has ended');
    this.name = 'Overtaken';
  }
}

/** Locks the import; throws `Overtaken` unless it is still active and at `nextRow`. */
async function lockActive(tx: TenantWriteTx, importId: string, nextRow: number): Promise<void> {
  const [now] = await tx.query<{ status: ImportStatus; next_row: number }>(
    `select status, next_row from tenant.imports
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, importId],
  );
  if (!now || !ACTIVE.has(now.status) || now.next_row !== nextRow) throw new Overtaken();
}

/** A write of the job on the import, as the system actor of the run. */
function importChange<T>(
  ctx: JobContext,
  { id: importId, type_id: typeId }: Pick<ImportRow, 'id' | 'type_id'>,
  action: string,
  apply: (tx: TenantWriteTx) => Promise<T>,
  details: (result: T) => { [key: string]: Json },
): Change<T> {
  return {
    actor: ctx.actor,
    action,
    object: { kind: 'import', id: importId },
    authorize: async () => {},
    validate: async () => {},
    apply,
    // Ids and counts only: the cells are personal data. The type says who may see the counts.
    audit: (result) => ({ importId, typeId, ...details(result) }),
    events: (result) => [{ topic: action, payload: { importId, ...details(result) } }],
  };
}

/**
 * Ends the import `failed` with `errors` added (at most `IMPORT_MAX_ERRORS` kept) and `failed`
 * raised by `failedRows`, and deletes its chunks, in one `ctx.commit` (which records the event
 * done). The first of `errors` is why it ended: it is kept also when the rows before filled the
 * list, in the place of the last of theirs. With `reached` (the rows before it were taken) the import
 * keeps that place and the counts of what was written. Throws `Overtaken`, nothing written, when the
 * import is no longer active or no longer at `nextRow`.
 */
async function endFailed(
  ctx: JobContext,
  row: ImportRow,
  errors: ImportError[],
  failedRows: number,
  reached?: number,
): Promise<void> {
  const before = errorsOf(row.errors).slice(0, IMPORT_MAX_ERRORS - 1);
  const kept = [...before, ...errors].slice(0, IMPORT_MAX_ERRORS);
  await ctx.commit(
    importChange(
      ctx,
      row,
      'records.import.fail',
      async (tx) => {
        await lockActive(tx, row.id, row.next_row);
        const counts = reached === undefined ? null : await writtenCounts(tx, row.id);
        await tx.query(
          `update tenant.imports
              set status = 'failed', finished_at = now(), failed = failed + $3,
                  errors = $4::jsonb, next_row = coalesce($5, next_row),
                  created = coalesce($6, created), updated = coalesce($7, updated)
            where tenant_id = $1::uuid and id = $2::uuid`,
          [
            tx.tenantId,
            row.id,
            failedRows,
            JSON.stringify(kept),
            reached ?? null,
            counts?.created ?? null,
            counts?.updated ?? null,
          ],
        );
        await deleteChunks(tx, row.id);
        return { status: 'failed', ...counts };
      },
      (result) => result,
    ),
  );
}

/** A count the database or its transaction ended for the time it took. */
const countGivenUp = (error: unknown): boolean =>
  error instanceof TransactionTimeoutError ||
  (error as { code?: unknown } | null)?.code === '57014';

/**
 * How many records `rows` may still create: as many as they ask for (`Infinity`) where the tenant has
 * no limit, they create none or all of them fit, and where limits only observe. The records are
 * counted now, whatever was measured last.
 */
async function roomFor(tenantId: string, schema: SchemaView, creates: () => Promise<number>) {
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (!runtime) return Number.POSITIVE_INFINITY;
  const { limits } = await tenantAllowance(tenantId, runtime);
  if (quotaLimit(limits, RECORDS_COUNT.key) === null) return Number.POSITIVE_INFINITY;
  const add = await creates();
  if (add === 0) return Number.POSITIVE_INFINITY;
  const cache: QuotaUsageCache = {
    async usageNow() {
      let latest: number;
      try {
        latest = await countRecords(tenantId, schema);
      } catch (error) {
        // Too many to count in the time a statement has: the use measured last, as the start asks.
        // Then the limit holds no better than that use is, so somebody has to hear of it.
        if (!countGivenUp(error)) throw error;
        console.warn(JSON.stringify({ msg: 'records.import.count_given_up', tenantId }));
        return usageNow(tenantId);
      }
      const latestDay = new Date().toISOString().slice(0, 10);
      return { [RECORDS_COUNT.metric]: { latest, latestDay, monthSum: latest } };
    },
    note() {},
  };
  const refusal = await quotaRefusal(
    { tenantId, limits, cache, count: liveRecordsOf(tenantId) },
    RECORDS_COUNT.key,
    add,
  );
  return refusal === null ? Number.POSITIVE_INFINITY : Math.max(0, refusal.limit - refusal.used);
}

/** The billing stage of the tenant now, read from the platform. */
const billingStage = async (tenantId: string): Promise<BillingStageName> =>
  (await platformApi().billing_stage(tenantId)).stage;

/**
 * The handler of `records.import { importId }` (see the top of this file). Answers `again` while
 * rows are left (after `RECORDS_IMPORT_PAUSE_SECONDS` while the tenant cannot write), and nothing
 * once the import is finished, gone or never named.
 */
export async function runImport(
  ctx: JobContext,
  options: RecordsImportOptions = {},
): Promise<JobResult> {
  const importId = importIdOf(ctx);
  if (!importId) return;
  try {
    return await runSlice(ctx, importId, options);
  } catch (error) {
    if (!(error instanceof Overtaken)) throw error;
    // Ends with the import: a run is overtaken only after another one moved `next_row`.
    const now = await readImport(ctx.db, importId);
    return now && ACTIVE.has(now.status) ? { again: { afterSeconds: 0 } } : undefined;
  }
}

/** One slice of `runImport`; throws `Overtaken` when the import moved on without this run. */
async function runSlice(
  ctx: JobContext,
  importId: string,
  options: RecordsImportOptions,
): Promise<JobResult> {
  const clock = options.clock ?? Date.now;
  const sliceMs = options.sliceMs ?? SLICE_MS;
  const batchRows = Math.max(1, options.batchRows ?? BULK_BATCH_ROWS);

  const row = await readImport(ctx.db, importId);
  if (!row || !ACTIVE.has(row.status)) return;
  const stage = await (options.stageOf ?? billingStage)(ctx.tenantId);
  if (stage === 'restricted' || stage === 'shut') {
    return { again: { afterSeconds: RECORDS_IMPORT_PAUSE_SECONDS } };
  }
  if (ctx.signal.aborted) return { again: { afterSeconds: 0 } };

  // The importer as a request of theirs would act now; nobody else's rights. An import a support
  // session started is written as that session's requests are: the person, with the staff id.
  const importer = await recipientAccess(
    ctx.db,
    ctx.tenantId,
    row.created_by,
    ctx.idempotencyKey,
    row.started_by_staff,
  );
  if (!importer) {
    await endFailed(ctx, row, [{ row: 0, field: null, message: 'no_access' }], 0);
    return;
  }
  const { access, store } = importer;
  const type = access.schema.types.find((t) => t.id === row.type_id);
  if (!type) {
    await endFailed(ctx, row, [{ row: 1, field: null, message: 'not_found' }], 1);
    return;
  }
  const rule = policyOf(access.policy, type.id);
  if (!mayImport(rule, row.mode)) {
    await endFailed(ctx, row, [{ row: 1, field: null, message: 'forbidden' }], 1);
    return;
  }
  const { columns, errors: refused } = readHeader(type, rule, headerOf(row.header));
  if (refused.length > 0) {
    await endFailed(ctx, row, refused, 1);
    return;
  }
  let match: FieldDef | undefined;
  if (row.match_field_id !== null) {
    const found = matchFieldOf(type, rule, columns, row.match_field_id);
    if ('code' in found) {
      await endFailed(ctx, row, [{ row: 1, field: null, message: found.code }], 1);
      return;
    }
    match = found.field;
  }

  if (row.status === 'queued') {
    await commitChange(
      ctx.db,
      importChange(
        ctx,
        row,
        'records.import.run',
        async (tx) => {
          await tx.query(
            `update tenant.imports set status = 'running'
              where tenant_id = $1::uuid and id = $2::uuid and status = 'queued'`,
            [tx.tenantId, row.id],
          );
          return null;
        },
        () => ({ status: 'running' }),
      ),
    );
  }

  const from = row.next_row;
  const lines = await readLines(ctx.db, row.id, from, Math.min(batchRows, row.rows - from));
  const done = await claimedIds(
    ctx.db,
    lines.flatMap((l) => (l.commandId ? [l.commandId] : [])),
  );
  const claimed = async (commandId: string) => (await claimedIds(ctx.db, [commandId])).size > 0;
  const locked = lockedFields(rule);
  // The tenant's legal entities as they are for this slice, when the file has such a column or an
  // overtaken row must be checked as the store would.
  const entities = await importEntities(ctx.db, type, columns, locked, match !== undefined);
  const importedBy = { schema: access.schema, actor: { userId: row.created_by } };
  const sameValue = match ? linesByMatch(lines, columns, match) : null;
  /** What to check `line` against when a later row of its match value is written, by any run. */
  const overtaken = async (line: Line): Promise<DryRow | undefined> => {
    const value = match && line.cells ? matchValueOf(columns, match, line.cells) : null;
    const later = (value === null ? [] : (sameValue?.get(value) ?? [])).flatMap((l) =>
      l.index > line.index && l.commandId ? [l.commandId] : [],
    );
    return (await claimedIds(ctx.db, later)).size > 0
      ? dryRowOf(importedBy, type, rule, locked, entities)
      : undefined;
  };
  const keyOf = fieldKeys(type);
  const creates = (cells: readonly (readonly string[])[]) =>
    rowsToCreate(store, type.id, row.mode, columns, cells, match);
  let room = await roomFor(ctx.tenantId, access.schema, () =>
    creates(
      lines.flatMap((l) => (l.cells && !(l.commandId && done.has(l.commandId)) ? [l.cells] : [])),
    ),
  );
  // The store refuses a row of an importer who may not create with its own reason.
  const mayCreate = rule?.create.allow === true;
  const lastDone = lines.findLast((l) => l.commandId && done.has(l.commandId))?.index ?? -1;
  const started = clock();
  const found: ImportError[] = [];
  let failed = 0;
  const fail = (rowNumber: number, field: string | null, message: string) => {
    failed += 1;
    found.push({ row: rowNumber, field, message });
  };
  let position = from;
  let cut = false;
  for (const line of lines) {
    if (ctx.signal.aborted) {
      cut = true;
      break;
    }
    if (position > from && clock() - started >= sliceMs) break;
    // A row missing from the chunks is not skipped silently: it stops the slice here.
    if (line.index !== position) break;
    position += 1;
    const rowNumber = line.index + 2;
    if (!line.cells || !line.commandId) {
      fail(rowNumber, null, 'invalid_row');
      continue;
    }
    // A version belongs to the record the row names by its id: not for a blank line, an import that
    // creates or one that finds the record by its match field.
    if (line.version !== undefined && (row.mode !== 'upsert' || match || isBlankRow(line.cells))) {
      fail(rowNumber, null, 'invalid_row');
      continue;
    }
    if (isBlankRow(line.cells)) continue;
    // Written by an earlier run (its claim committed with the row).
    if (done.has(line.commandId)) continue;
    const parsed = resolveEntities(
      readRow(columns, line.cells, keyOf),
      columns,
      entities,
      locked,
      keyOf,
    );
    if (line.version !== undefined && parsed.id === undefined) {
      fail(rowNumber, null, 'invalid_row');
      continue;
    }
    parsed.version = line.version;
    if (parsed.errors.length > 0) {
      failed += 1;
      for (const e of parsed.errors) found.push({ row: rowNumber, ...e });
      continue;
    }
    try {
      const wrote = await writeCommandRow(store, type, row.mode, parsed, line.commandId, claimed, {
        match,
        locked,
        overtaken: () => overtaken(line),
        beforeCreate: async () => {
          if (!mayCreate) return;
          const again = line.index <= lastDone;
          if (!again && room <= 0) throw new NoRoom();
          try {
            await needImportRoom(ctx.tenantId, line.commandId ?? undefined);
          } catch (error) {
            // A row that was refused before keeps its own reason, when it still has one.
            if (again && isRecordsFull(error)) {
              const dry = dryRowOf(importedBy, type, rule, locked, entities);
              await writeRow(store, type, row.mode, parsed, { match, dry });
            }
            throw error;
          }
        },
      });
      if (wrote === 'created') room -= 1;
    } catch (error) {
      // Rows after this one are written already, so it alone is left out.
      if (isRecordsFull(error) && line.index <= lastDone) {
        fail(rowNumber, null, 'quota_exceeded');
        continue;
      }
      // The workspace is full: this row and all after it are left, and what was taken stays.
      if (error instanceof NoRoom || isRecordsFull(error)) {
        const reason = { row: rowNumber, field: null, message: 'quota_exceeded' };
        await endFailed(ctx, row, [reason, ...found], failed, line.index);
        return;
      }
      // The lookup by the match field was refused on a large type: no row is to blame. While the
      // field's index fills the import waits, with no progress stored: the rows written are skipped
      // by their command ids. Any other refusal would come again at every run.
      if (error instanceof QueryLimitError) {
        if (error.code === 'FILTER_INDEX_FILLING') {
          return { again: { afterSeconds: RECORDS_IMPORT_PAUSE_SECONDS } };
        }
        const reason = { row: 1, field: null, message: 'match_unavailable' };
        await endFailed(ctx, row, [reason, ...found], failed + 1);
        return;
      }
      // What the importer may not write is reported as `importCsv` reports it; any other error
      // fails the run, and the next run goes on from the last progress commit.
      const cells = rowErrors(error, keyOf);
      failed += 1;
      for (const e of cells) found.push({ row: rowNumber, ...e });
    }
  }
  // A run that was cut off writes nothing more: the continuation or the retry skips the rows it
  // wrote (their command ids are in the log) and judges the others again.
  if (cut) return { again: { afterSeconds: 0 } };
  // No stored row where the import stands (its chunks are gone): it cannot go on.
  if (position === from && from < row.rows) {
    await endFailed(ctx, row, [{ row: from + 2, field: null, message: 'rows_missing' }], 0);
    return;
  }
  const errors = [...errorsOf(row.errors), ...found].slice(0, IMPORT_MAX_ERRORS);

  if (position >= row.rows) {
    await ctx.commit(
      importChange(
        ctx,
        row,
        'records.import.done',
        async (tx): Promise<{ [key: string]: Json }> => {
          await lockActive(tx, row.id, from);
          const { created, updated } = await writtenCounts(tx, row.id);
          await tx.query(
            `update tenant.imports
                set status = 'done', finished_at = now(), next_row = $3, created = $4,
                    updated = $5, failed = failed + $6, errors = $7::jsonb
              where tenant_id = $1::uuid and id = $2::uuid`,
            [tx.tenantId, row.id, position, created, updated, failed, JSON.stringify(errors)],
          );
          await deleteChunks(tx, row.id);
          return { status: 'done', created, updated };
        },
        (result) => result,
      ),
    );
    return;
  }

  await commitChange(
    ctx.db,
    importChange(
      ctx,
      row,
      'records.import.progress',
      async (tx) => {
        await lockActive(tx, row.id, from);
        await tx.query(
          `update tenant.imports
              set next_row = $3, failed = failed + $4, errors = $5::jsonb
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, row.id, position, failed, JSON.stringify(errors)],
        );
        return null;
      },
      () => ({ nextRow: position }),
    ),
  );
  return { again: { afterSeconds: 0 } };
}

/** Defines `records.import`, started by `job.records.import`, unless this process knows it. */
export function registerRecordsImportJob(options: RecordsImportOptions = {}): void {
  if (jobByName(RECORDS_IMPORT_JOB)) return;
  // Started by the event `job.records.import { importId }` that `importStart` writes (`jobEvent`).
  defineJob({
    name: RECORDS_IMPORT_JOB,
    queue: 'bulk',
    feature: 'records.csv',
    handler: (ctx) => runImport(ctx, options),
  });
}
