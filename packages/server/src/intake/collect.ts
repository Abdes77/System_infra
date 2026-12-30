// Reading the source of a project (docs/design/part-40-core.md sections 4.5 and 5.1;
// autobuild/SPEC.md Q40.105, Q40.115): who reads which kind of source, and the question to the
// malware scanner that comes before anything reads an uploaded file. The job that runs a collector
// is `../jobs/intake-collect.ts`.
//
// A collector does one bounded slice a call and says how it went. It saves what it read together
// with `progress` or `cursor` in one `commitInSlice`, so that a run that breaks off between two saves
// goes on from the last one. It never calls `ctx.commit`: that records the event of the run done, and
// the next slice would not run. A wait is an answer (`again` with seconds), never a sleep.
import { INTAKE_LIMITS, intakeLimitsOf } from '@erp/config';
import {
  type Change,
  commitChange,
  type JsonObject,
  positiveIntegerOr,
  type TenantWriteTx,
} from '@erp/db';
import type { Cell, SourceTable } from '@erp/intake';
import {
  type ReadLimits,
  type ReadNotice,
  type ReadNoticeCode,
  type ReadResult,
  readSource,
} from '@erp/intake-files';
import type { JobContext } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { objectStore } from '../adapters/object-store.ts';
import { cannotBeScanned, scanFile } from '../adapters/scan.ts';
import { extensionOf } from '../files/detect.ts';
import { SCAN_GIVE_UP_SECONDS, scanDelaySeconds } from '../jobs/file-jobs.ts';
import type { Recipient } from '../notifications/recipient.ts';
import { restore } from '../procedures/csv-import.ts';
import {
  beginObject,
  cleanText,
  cut,
  endObject,
  keysOf,
  replacedBy,
  rowBytes,
  type Size,
  STAGE_PAGE_ROWS,
  stagePage,
  takenAt,
} from './stage.ts';
import {
  activeRunOf,
  change,
  IntakeConflictError,
  type IntakeProject,
  type IntakeRun,
  type IntakeSource,
  nextSource,
  progressOf,
  projectChanged,
  runAtWork,
  runChanged,
  type SourceFile,
  saveCursor,
  saveProgress,
  touch,
  withRowsAfter,
} from './store.ts';
import {
  dropSourceFile,
  removeSourceBytes,
  SOURCE_FILE_KIND,
  SOURCE_TYPES,
  type SourceType,
} from './uploads.ts';

// ---------- who reads what ----------

export interface CollectSlice {
  ctx: JobContext;
  run: IntakeRun;
  project: IntakeProject;
  /** Whose project it is, with the rights of this moment. */
  owner: Recipient;
  /** The run's two states as last saved (`saveProgress`, `saveCursor`); `{}` in a new run. */
  progress: JsonObject;
  cursor: JsonObject;
  /** The workspace's resolved limits, read anew for every slice (`stagePage`). */
  limits: Readonly<Record<string, number>>;
  /** How long this call may work, in milliseconds of `clock`; at least one step is always done. */
  sliceMs: number;
  clock: () => number;
}

/** `done` and `stopped` end the run, `paused` leaves it to the person to go on (`collect.start`). */
export type CollectAnswer =
  /** `confirm`, with the project locked: may the run end? False: nothing is written, once more. */
  | { state: 'done'; confirm?: (tx: TenantWriteTx) => Promise<boolean> }
  | { state: 'again'; afterSeconds: number }
  /** `code`: at most 64 characters, the run's `error_code`; never a text of the source. */
  | { state: 'paused' | 'stopped'; code: string };

export type Collector = (slice: CollectSlice) => Promise<CollectAnswer>;

const collectors = new Map<IntakeProject['sourceKind'], Collector>();

/**
 * Sets who reads the sources of `kind`, in place of who did, and answers a function that puts that
 * one back (tests).
 */
export function registerCollector(
  kind: IntakeProject['sourceKind'],
  collector: Collector,
): () => void {
  const before = collectors.get(kind);
  collectors.set(kind, collector);
  return () => {
    if (collectors.get(kind) !== collector) return;
    if (before) collectors.set(kind, before);
    else collectors.delete(kind);
  };
}

export const collectorOf = (kind: IntakeProject['sourceKind']): Collector | undefined =>
  collectors.get(kind);

/** Throws once the runner cut the slice off: from then on the next run of the job may be at work. */
function refuseCutOff(ctx: JobContext): void {
  if (ctx.signal.aborted) throw new Error(`${ctx.job}: the slice was cut off`);
}

/** `commitChange` for a write that does not end the run; refused once the runner cut the slice off. */
export async function commitInSlice<T>(ctx: JobContext, write: Change<T>): Promise<T> {
  refuseCutOff(ctx);
  return commitChange(ctx.db, write);
}

// ---------- the scanner ----------

export type SourceScan =
  | { state: 'clean' }
  /** No verdict yet: the slice ends with `again` after these seconds. */
  | { state: 'pending'; afterSeconds: number }
  /** The source is `failed` with the code; the run goes on with the others. */
  | { state: 'failed'; code: string };

type Source = Pick<SourceFile, 'id' | 'projectId' | 'fileId'>;

/** A write on a source, with its project locked. */
const writeSource = (
  ctx: JobContext,
  source: Source,
  action: string,
  apply: (tx: TenantWriteTx) => Promise<void>,
  code?: string,
): Promise<void> =>
  commitInSlice(ctx, {
    ...change(ctx.actor, action, 'source', source.id),
    authorize: async () => {},
    apply: async (tx) => {
      await touch(tx, source.projectId);
      await apply(tx);
    },
    audit: () => ({
      projectId: source.projectId,
      sourceId: source.id,
      fileId: source.fileId,
      ...(code === undefined ? {} : { reason: code }),
    }),
    events: () => [projectChanged(source.projectId)],
  });

/**
 * Ends a source that cannot be read; its file goes too, since nothing reads it any more. Tables that
 * were read from it already, in an earlier slice, count no more.
 */
async function failSource(ctx: JobContext, source: Source, code: string): Promise<SourceScan> {
  await writeSource(
    ctx,
    source,
    'file.fail',
    async (tx) => {
      const failed = await tx.query(
        `update tenant.intake_sources set state = 'failed', error_code = $3
          where tenant_id = $1::uuid and id = $2::uuid and state = 'uploaded' returning 1`,
        [tx.tenantId, source.id, code],
      );
      if (failed.length === 0) throw new NotFoundError();
      const stale = await tx.query<{ no: number }>(
        `update tenant.intake_objects set state = 'stale'
          where tenant_id = $1::uuid and project_id = $2::uuid and source_id = $3::uuid
          returning object_no as no`,
        [tx.tenantId, source.projectId, source.id],
      );
      const run = stale.length > 0 && (await activeRunOf(tx, source.projectId));
      if (run) {
        // What they replaced is gone all the same, and nothing stands in its place.
        const numbers = stale.map(({ no }) => no);
        const progress = withRowsAfter(await progressOf(tx, run.id), numbers, 0);
        await saveProgress(tx, { projectId: source.projectId, runId: run.id, progress });
      }
      await dropSourceFile(tx, source.fileId, code === 'infected' ? 'infected' : 'failed');
    },
    code,
  );
  await removeSourceBytes(ctx.db, ctx.actor, source.fileId);
  return { state: 'failed', code };
}

/**
 * Asks whether an `uploaded` source may be read; only `clean` says yes. The store is asked first:
 * a file whose bytes are gone fails its source, while a store or a scanner that throws is an error
 * of the run, which the queue tries again. A file found clean is not scanned a second time, so
 * every slice may ask. Never answers the bytes.
 */
export async function scanSource(ctx: JobContext, source: Source): Promise<SourceScan> {
  // By the database's clock, which also wrote `asked_scan_at`.
  const [file] = await ctx.db.read((tx) =>
    tx.query<{ status: string | null; asked: number | null }>(
      `select f.status, extract(epoch from now() - s.asked_scan_at)::float8 as asked
         from tenant.intake_sources s
         left join tenant.file_objects f
           on f.tenant_id = s.tenant_id and f.id = s.file_id and f.kind = $3
              and f.deleted_at is null
        where s.tenant_id = $1::uuid and s.id = $2::uuid and s.project_id = $4::uuid
          and s.state = 'uploaded'`,
      [tx.tenantId, source.id, SOURCE_FILE_KIND, source.projectId],
    ),
  );
  if (!file) throw new NotFoundError();
  const store = objectStore();
  if (!store) throw new Error('intake: no object store is configured');
  const ref = { tenantId: ctx.tenantId, fileId: source.fileId };
  const stat = await store.stat(ref);
  // A file that was dropped is out of use, whatever the store still holds.
  if (!stat || (file.status !== 'scanning' && file.status !== 'clean')) {
    return failSource(ctx, source, 'file_gone');
  }
  if (file.status === 'clean') return { state: 'clean' };

  const result = await scanFile(ref);
  const { verdict } = result;
  if (verdict === 'infected') return failSource(ctx, source, 'infected');
  // Final at once: a source holds its file from the start, as a record does in `files.scan`.
  if (cannotBeScanned(result)) return failSource(ctx, source, 'scan_failed');
  if (verdict === 'pending') {
    if (file.asked === null) {
      await writeSource(ctx, source, 'file.scan_ask', async (tx) => {
        await tx.query(
          `update tenant.intake_sources set asked_scan_at = now()
            where tenant_id = $1::uuid and id = $2::uuid and asked_scan_at is null`,
          [tx.tenantId, source.id],
        );
      });
    }
    const asked = file.asked ?? 0;
    if (asked >= SCAN_GIVE_UP_SECONDS) return failSource(ctx, source, 'scan_failed');
    return { state: 'pending', afterSeconds: scanDelaySeconds(asked) };
  }
  await writeSource(ctx, source, 'file.clean', async (tx) => {
    const cleared = await tx.query(
      `update tenant.file_objects set status = 'clean', scanned_at = now()
        where tenant_id = $1::uuid and id = $2::uuid and kind = $3 and status = 'scanning'
        returning 1`,
      [tx.tenantId, source.fileId, SOURCE_FILE_KIND],
    );
    if (cleared.length === 0) throw new NotFoundError();
  });
  return { state: 'clean' };
}

// ---------- the files of a project (section 5.1) ----------

/** An uploaded file whose turn has come; the scanner called it clean. */
export interface SourceRead extends CollectSlice {
  source: SourceFile & { name: string };
  /** The milliseconds of this slice that are over, the reading of files included. */
  passed: () => number;
}
export type ReadAnswer =
  /** The reader called `sourceStaged` in its last commit. */
  | { state: 'staged' }
  /** The file is `failed` with the code; the run goes on with the others. */
  | { state: 'failed'; code: string }
  | { state: 'again'; afterSeconds: number };
export type SourceReader = (read: SourceRead) => Promise<ReadAnswer>;

const readers = new Map<SourceType['reader'], SourceReader>();

/** Sets who reads the files `SOURCE_TYPES` gives to `name`, and answers how to undo it (tests). */
export function registerReader(name: SourceType['reader'], reader: SourceReader): () => void {
  const before = readers.get(name);
  readers.set(name, reader);
  return () => {
    if (before) readers.set(name, before);
    else readers.delete(name);
  };
}

const numberIn = (state: JsonObject, name: string): number => Number(state[name] ?? 0);

/**
 * Ends the reading of a file, in the reader's last commit for it. `progress` is what the run keeps
 * from here on; that a file was read is noted in it.
 */
export async function sourceStaged(
  tx: TenantWriteTx,
  { run, source }: Pick<SourceRead, 'run' | 'source'>,
  progress: JsonObject,
  notices: IntakeSource['notices'],
): Promise<void> {
  await saveProgress(tx, {
    projectId: run.projectId,
    runId: run.id,
    progress: { ...progress, staged: numberIn(progress, 'staged') + 1 },
  });
  const staged = await tx.query(
    `update tenant.intake_sources set state = 'staged', notices = $3::jsonb
      where tenant_id = $1::uuid and id = $2::uuid and state = 'uploaded' returning 1`,
    [tx.tenantId, source.id, JSON.stringify(notices)],
  );
  if (staged.length === 0) throw new NotFoundError();
}

/**
 * The collector of `files`: one uploaded file after the other, the oldest first, each asked of the
 * scanner before anything reads it. A file that cannot be read ends `failed` and the others go on;
 * a run that could read none of them ends with `no_source_read`.
 */
const collectFiles: Collector = async (slice) => {
  const { ctx, run, project, clock, sliceMs } = slice;
  const started = clock();
  const passed = () => clock() - started;
  for (let isFirst = true; ; isFirst = false) {
    const now = await runAtWork(ctx.db, run.id, 'collect');
    // The job sees that the run is over or is to end.
    if (!now || now.run.cancelRequested) return { state: 'again', afterSeconds: 0 };
    const { progress, cursor } = now;
    const goOn = typeof cursor.sourceId === 'string' ? cursor.sourceId : null;
    const source = await nextSource(ctx.db, project.id, goOn);
    if (!source) {
      return numberIn(progress, 'staged') > 0
        ? { state: 'done' }
        : { state: 'stopped', code: 'no_source_read' };
    }
    // Reading one more file may take as long as the first took, so it needs most of a slice.
    if (!isFirst && passed() >= sliceMs / 4) return { state: 'again', afterSeconds: 0 };

    const scan = await scanSource(ctx, source);
    if (scan.state === 'pending') return { state: 'again', afterSeconds: scan.afterSeconds };
    if (scan.state === 'failed') continue;
    const type = SOURCE_TYPES[extensionOf(source.name)];
    const reader = type && readers.get(type.reader);
    const answer: ReadAnswer = reader
      ? await reader({ ...slice, progress, cursor, source, passed })
      : { state: 'failed', code: 'reader_missing' };
    if (answer.state === 'again') return answer;
    if (answer.state === 'failed') await failSource(ctx, source, answer.code);
  }
};
registerCollector('files', collectFiles);

// ---------- a file of tables ----------

/**
 * The most cells and rows of one file, all its tables together; the one place that names them.
 * `cells`, those a short row is padded with included: a workbook takes 4 to 5 us a cell, so this many
 * are read in 6 to 7 s, and a slice of 20 s has room for a slower machine and a page. The reader's own
 * limit, 5,000,000, would take more than the slice. A text file reads some 8 times faster, but what a
 * file is, only the reader knows. `rows` is the reader's own limit of one table.
 */
export const FILE_MAX = { cells: 1_500_000, rows: 250_000 } as const;
/**
 * `FILE_MAX` as this process holds it. `INTAKE_FILE_MAX_CELLS` and `INTAKE_FILE_MAX_ROWS` lower it on a
 * worker with less memory or time, without a change of code; neither raises it.
 */
function fileMax(): { cells: number; rows: number } {
  const { cells, rows } = FILE_MAX;
  return {
    cells: Math.min(cells, positiveIntegerOr(process.env.INTAKE_FILE_MAX_CELLS, cells)),
    rows: Math.min(rows, positiveIntegerOr(process.env.INTAKE_FILE_MAX_ROWS, rows)),
  };
}
/**
 * The most bytes a file unpacks to, and the most characters its cells give out: a workbook of
 * `FILE_MAX.cells` ordinary cells unpacks to 70 to 95 MB. The text files of a zip may unpack to
 * `maxBytes` together only, which the reader sees to.
 */
export const READ_MAX_UNPACKED_BYTES = 100_000_000;
/**
 * The most bytes of rows one commit writes, unless a single row has more: short cells take 150 ms a
 * megabyte, and a transaction has 5 s. 5,000 rows of 20 ordinary cells are 2.4 MB.
 */
export const PAGE_BYTES = 5_000_000;
/** The most bytes of one row: written alone, this many take 2.4 of the 5 s a transaction has. */
export const ROW_MAX_BYTES = 50_000_000;
/** How long a collect waits while another one of this process has a file in memory. */
export const READ_BUSY_SECONDS = 5;
/** The column a file of skipped rows has besides those of its table (section 5.5). */
export const PROBLEM_COLUMN = 'erp_import_problem';
/** The most notices of a source, as the check of its table counts them. */
const NOTICES_MAX = 100;

/** What a file may use while it is read: the least of the reader's, the server's and the project's. */
export function readLimitsOf(limits: Readonly<Record<string, number>>): Partial<ReadLimits> {
  const own = intakeLimitsOf(limits);
  const max = fileMax();
  const asked: Partial<ReadLimits> = {
    maxBytes: INTAKE_LIMITS.fileBytes.default,
    maxRows: Math.min(max.rows, own.rows),
    maxUnpackedBytes: Math.min(READ_MAX_UNPACKED_BYTES, own.stagedBytes),
    maxCells: max.cells,
  };
  // The reader takes its own, higher limit for a value that is no whole number.
  for (const [name, value] of Object.entries(asked)) {
    if (!Number.isInteger(value) || value < 0) throw new TypeError(`intake: ${name} is no limit`);
  }
  return asked;
}

/** A table as it is staged: one of skipped rows without its extra column and the export's quotes. */
function tableOf({ name, columns, rows }: SourceTable): SourceTable {
  const at = columns.indexOf(PROBLEM_COLUMN);
  if (at < 0) return { name, columns, rows };
  const own = <T extends Cell>(cells: readonly T[]) =>
    cells.toSpliced(at, 1).map((cell) => cell && restore(cell)) as T[];
  return { name, columns: own(columns), rows: rows.map(own) };
}

/** The notices whose `detail` is a fixed word of the reader or the name of an encoding. */
const WORDS: ReadonlySet<ReadNoticeCode> = new Set(['encoding_guessed', 'ragged_rows']);
/** The end of the `detail` of an entry that could not be read: why. */
const REASON = /: (encrypted|corrupt|empty)$/;

/**
 * The notices of a source, those that say the same as one with their count. What the reader names in
 * `detail` as skipped is an entry of a zip or a key of a JSON text, and nothing tells the two apart;
 * a key may be a person's name, so only the reason stays.
 */
function noticesOf(given: readonly ReadNotice[], cleaned: number): IntakeSource['notices'] {
  const notices = new Map<string, IntakeSource['notices'][number]>();
  const add = (code: string, table?: string, detail?: string, count?: number) => {
    const notice = {
      code,
      ...(table === undefined ? {} : { table: cut(cleanText(table), 200) }),
      ...(detail === undefined ? {} : { detail }),
    };
    const key = JSON.stringify(notice);
    const seen = notices.get(key);
    const sum = seen ? (seen.count ?? 1) + (count ?? 1) : count;
    notices.set(key, sum === undefined ? notice : { ...notice, count: sum });
  };
  if (cleaned > 0) add('characters_removed', undefined, undefined, cleaned);
  for (const { code, table, detail, count } of given) {
    const isWord = WORDS.has(code) || detail === 'more';
    add(code, table, isWord ? detail : REASON.exec(detail ?? '')?.[1], count);
  }
  const all = [...notices.values()];
  if (all.length <= NOTICES_MAX) return all;
  const kept = all.slice(0, NOTICES_MAX - 1);
  return [...kept, { code: 'more_notices', count: all.length - kept.length }];
}

/** Where the reading of a file stands: what `cursor` holds. */
interface Place {
  sourceId: string;
  /** The table being written, from 0 in the order of the file. */
  table: number;
  /** Its rows written so far. */
  rowNo: number;
  /** Its key and number once it was begun; null before. */
  objectKey: string | null;
  objectNo: number;
  /** Cells that lost a character: of the tables before, and of this one. */
  cleaned: number;
  cleanedHere: number;
  /** For the person who waits: rows written by the run, and those of the files opened so far. */
  done: number;
  total: number;
}

/** Whether a file is in memory: this process holds one at a time, with the rows made of it. */
let isReading = false;

class Refused extends Error {}
/** Whether the table was marked out of date while it was read: it has to be read from its start. */
const isStale = (error: unknown): boolean =>
  error instanceof IntakeConflictError && error.reason === 'object_stale';

async function read({ ctx, source, limits }: SourceRead): Promise<ReadResult | null> {
  const store = objectStore();
  if (!store) throw new Error('intake: no object store is configured');
  const bytes = await store.read({ tenantId: ctx.tenantId, fileId: source.fileId });
  return bytes && readSource({ bytes, fileName: source.name, limits: readLimitsOf(limits) });
}

/** How many rows from `from` on one commit writes. */
function pageOf(rows: readonly Cell[][], from: number): Cell[][] {
  let to = from;
  for (let bytes = 0; to < rows.length && to - from < STAGE_PAGE_ROWS; to++) {
    bytes += rowBytes(rows[to] as Cell[]);
    if (bytes > PAGE_BYTES && to > from) break;
  }
  return rows.slice(from, to);
}

const sumOf = (sizes: readonly Size[]): Size => ({
  rows: sizes.reduce((sum, size) => sum + size.rows, 0),
  bytes: sizes.reduce((sum, size) => sum + size.bytes, 0),
});

/** Reads the file and writes its tables from where the run stands, until the slice is over. */
async function stageTables(at: SourceRead): Promise<ReadAnswer> {
  const { ctx, run, source, progress, passed, sliceMs } = at;
  const ids = { projectId: run.projectId, runId: run.id };
  const again: ReadAnswer = { state: 'again', afterSeconds: 0 };
  const result = await read(at);
  if (!result) return { state: 'failed', code: 'file_gone' };
  if (!result.ok) return { state: 'failed', code: result.code };
  const tables = result.bundle.tables.map(tableOf);

  const limits = intakeLimitsOf(at.limits);
  const written = Array.isArray(progress.tables) ? (progress.tables as number[]) : [];
  const isNew = at.cursor.sourceId !== source.id;
  const done = numberIn(at.cursor, 'done');
  let place: Place = isNew
    ? {
        sourceId: source.id,
        table: 0,
        rowNo: 0,
        objectKey: null,
        objectNo: 0,
        cleaned: 0,
        cleanedHere: 0,
        done,
        total: done + tables.reduce((sum, { rows }) => sum + rows.length, 0),
      }
    : (at.cursor as unknown as Place);

  // The keys this collect has taken, and what each table still to be begun replaces.
  const next = place.table + (place.objectKey === null ? 0 : 1);
  const { taken, held, replaced } = await ctx.db.read(async (tx) => {
    const keys = await keysOf(tx, ids.projectId, written);
    const all = place.objectKey === null ? keys : [...keys, place.objectKey];
    const later = await replacedBy(tx, ids.projectId, tables.slice(next), all, source.id);
    return { taken: keys, ...later };
  });
  if (isNew) {
    const old = sumOf(replaced);
    const rows = place.total - place.done;
    // The reader counts the rows of each table by itself.
    if (rows > fileMax().rows || held.rows - old.rows + rows > limits.rows)
      return { state: 'failed', code: 'too_many_rows' };
    let bytes = held.bytes - old.bytes;
    for (const table of tables) {
      for (const row of table.rows) {
        const size = rowBytes(row);
        if (size > ROW_MAX_BYTES) return { state: 'failed', code: 'row_too_large' };
        bytes += size;
      }
    }
    if (bytes > limits.stagedBytes) return { state: 'failed', code: 'too_many_bytes' };
  }

  /** One commit of the table: `write` says where the run then stands. */
  const commit = async (
    action: string,
    write: (tx: TenantWriteTx) => Promise<Place | null>,
  ): Promise<void> => {
    const { objectNo } = place;
    const saved = await commitInSlice(ctx, {
      ...change(ctx.actor, action, 'run', run.id),
      authorize: async () => {},
      apply: async (tx) => {
        const to = await write(tx);
        // Of a file that is through only the two numbers stay.
        const cursor = to ?? { done: place.done, total: place.total };
        await saveCursor(tx, { ...ids, cursor: { ...cursor } });
        return to;
      },
      audit: () => ({ ...ids, sourceId: source.id, objectNo }),
      events: () => [runChanged(ids.projectId, ids.runId, 'running')],
    });
    place = saved ?? { ...place, table: tables.length };
  };

  const writePage = (table: SourceTable, objectKey: string) => {
    const rows = pageOf(table.rows, place.rowNo);
    // What later tables of the file replace is still there and will go.
    const later = sumOf(replaced.slice(place.table + 1 - next));
    return commit('table.page', async (tx) => {
      const staged = await stagePage(tx, {
        ...ids,
        objectKey,
        table: { columns: table.columns, rows },
        readIds: null,
        limits: {
          [INTAKE_LIMITS.rows.key]: limits.rows + later.rows,
          [INTAKE_LIMITS.stagedBytes.key]: limits.stagedBytes + later.bytes,
        },
      });
      if ('refused' in staged) throw new Refused(staged.refused);
      const rowNo = place.rowNo + rows.length;
      // Another run of the job, cut off but not yet at its end, wrote or emptied it meanwhile.
      if (staged.rows !== rowNo) throw new IntakeConflictError('object_stale');
      return {
        ...place,
        rowNo,
        cleanedHere: place.cleanedHere + staged.cleaned,
        done: place.done + rows.length,
      };
    });
  };

  const endTable = async (table: SourceTable, objectKey: string): Promise<void> => {
    const tablesNow = [...written, place.objectNo];
    const cleaned = place.cleaned + place.cleanedHere;
    const isLast = place.table + 1 === tables.length;
    await commit('table.end', async (tx) => {
      const { state, rows } = await endObject(tx, { projectId: ids.projectId, objectKey });
      if (state === 'stale' || rows !== table.rows.length)
        throw new IntakeConflictError('object_stale');
      // As it is now: `beginObject` notes in it what a table replaces.
      const begun = await progressOf(tx, ids.runId);
      const progress = { ...withRowsAfter(begun, [place.objectNo], rows), tables: tablesNow };
      if (isLast) {
        const notices = noticesOf(result.notices, cleaned);
        await sourceStaged(tx, at, progress, notices);
        return null;
      }
      await saveProgress(tx, { ...ids, progress });
      return {
        ...place,
        table: place.table + 1,
        rowNo: 0,
        objectKey: null,
        objectNo: 0,
        cleaned,
        cleanedHere: 0,
      };
    });
    written.push(tablesNow.at(-1) as number);
    taken.push(objectKey);
  };

  while (place.table < tables.length) {
    const table = tables[place.table] as SourceTable;
    if (place.objectKey === null) {
      // It empties the table, which the next run of the job may be filling by now.
      refuseCutOff(ctx);
      const { done, objectKey, objectNo } = await beginObject(ctx.db, ctx.actor, {
        ...ids,
        name: table.name,
        columns: table.columns,
        sourceId: source.id,
        empty: true,
        // One that was begun already, by this slice or one before, is found again by the same.
        bySignature: true,
        taken: takenAt(tables, place.table, taken),
      });
      if (done) place = { ...place, objectKey, objectNo };
      else if (passed() >= sliceMs) return again;
      // At least one page or a part of the old rows in every slice, so that each one moves on.
      continue;
    }
    try {
      if (place.rowNo < table.rows.length) await writePage(table, place.objectKey);
      else await endTable(table, place.objectKey);
    } catch (error) {
      if (error instanceof Refused) return { state: 'failed', code: error.message };
      if (!isStale(error)) throw error;
      place = {
        ...place,
        rowNo: 0,
        objectKey: null,
        cleanedHere: 0,
        done: place.done - place.rowNo,
      };
      continue;
    }
    if (passed() >= sliceMs && place.table < tables.length) return again;
  }
  return { state: 'staged' };
}

registerReader('tables', async (at) => {
  if (isReading) return { state: 'again', afterSeconds: READ_BUSY_SECONDS };
  isReading = true;
  try {
    return await stageTables(at);
  } finally {
    isReading = false;
  }
});
