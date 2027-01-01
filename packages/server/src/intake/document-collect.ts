// Exact reading of a document in the collect (track TIMPU; autobuild/SPEC.md Q40.472 as changed by
// autobuild/CORRECTIONS.md 1, 2, 7, 9, 18 and 19): the reader `documents` of `collect.ts`. It asks the
// outside reader through its port, puts the tables that reader found into staging with the place of
// every cell, and keeps the other text in the parts of the document for the model.
//
// - One slice makes one call: a whole document, or 25 pages of a PDF. What a call gave is written in
//   several commits, first the parts, then the rows. How far that got stands in `intake_documents`
//   (`position`), never in the run, so that a later run goes on too. A slice that finds a `position`
//   asks for the same once more and writes on from there.
// - Each commit locks the project and compares the document with what this slice saw last. Another
//   run of the job, cut off but not yet at its end, or an erasure may have changed it: then nothing is
//   written, and the next slice looks anew.
// - Nothing the reader says is believed: the port checked each answer by itself, `follows` checks it
//   against what the calls before gave.
// - No text of the document and no name goes into an audit entry, an event, an error, `cursor` or
//   `progress`: ids, numbers and codes only.
import { createHash } from 'node:crypto';
import { INTAKE_LIMITS, intakeLimitsOf } from '@erp/config';
import type { Row, TenantReadTx, TenantWriteTx } from '@erp/db';
import type { Cell } from '@erp/intake';
import type { FoundTable, Place, ReadDocument } from '@erp/intake-docs';
import type { JobContext } from '@erp/jobs';
import { objectStore } from '../adapters/object-store.ts';
import { extensionOf } from '../files/detect.ts';
import {
  commitInSlice,
  noticesOf,
  oneInMemory,
  pageEnd,
  type ReadAnswer,
  refuseCutOff,
  registerReader,
  type SourceRead,
  sourceStaged,
  waitsNoMore,
} from './collect.ts';
import { hasOutsideReader, READER_FIGURES, readWithReader } from './document-reader.ts';
import {
  addPart,
  asStored,
  beginDocument,
  type DocumentAt,
  type DocumentPart,
  type DocumentPosition,
  documentMark,
  documentSoFar,
  emptyLines,
  hasLines,
  type PartSoFar,
  partsOf,
  type StoredDocument,
  saveDocument,
  type TableHead,
} from './document-store.ts';
import { beginObject, cleanText, cut, endObject, rowBytes, type Size, stagePage } from './stage.ts';
import {
  change,
  IntakeConflictError,
  progressOf,
  runChanged,
  saveCursor,
  touchStaging,
} from './store.ts';

/** What a slice must have left to call the reader: 14 s for the call, 4 s to fetch and to write. */
export const READER_NEEDS_MS = 18_000;
/** What has to be left of the run of the job for one commit more: they take well under a second. */
const COMMIT_NEEDS_MS = 3_000;
/** The most of one document (D14): more rows are an export, tables beyond are named in a notice. */
export const DOCUMENT_MAX = { rows: 20_000, tables: 50, columns: 50 } as const;
/**
 * The most lines, tables, columns and notices of a document, and characters of its names, over all calls:
 * twice what one answer may hold, so that a true one is never too much, also with the names said again.
 */
const OVER_ALL = { items: 2 * READER_FIGURES.maxItems, names: 2 * READER_FIGURES.maxChars };
/** The most characters of the name of a table or a column that are kept. */
const NAME_MAX = 200;

const AGAIN: ReadAnswer = { state: 'again', afterSeconds: 0 };
const CORRUPT: ReadAnswer = { state: 'failed', code: 'corrupt' };

/** The document, or a table of it, is not what this slice saw last. */
class Moved extends Error {}
/** The project takes no more; the message is the code. */
class Refused extends Error {}

const nameOf = (text: string): string => cut(cleanText(text.slice(0, 2 * NAME_MAX)), NAME_MAX);

// ---------- what is there ----------

interface Staged extends Size {
  objectNo: number;
  key: string;
  state: 'staging' | 'ready' | 'stale';
  /** Whether it comes from this source. */
  isOwn: boolean;
}
const stagedIn = (
  tx: TenantReadTx | TenantWriteTx,
  { projectId, sourceId }: DocumentAt,
): Promise<Staged[]> =>
  tx.query<Row & Staged>(
    `select object_no as "objectNo", object_key as key, state, rows, bytes::float8 as bytes,
            source_id is not distinct from $3::uuid as "isOwn"
       from tenant.intake_objects where tenant_id = $1::uuid and project_id = $2::uuid`,
    [tx.tenantId, projectId, sourceId],
  );

interface SoFar {
  document: StoredDocument;
  parts: PartSoFar[];
}
/** All that the reader gave is written; only the end of the source is left. */
const isRead = ({ document }: SoFar): boolean =>
  document.position === null && document.resume === null;

/** Whether each table that was begun still takes rows: one marked out of date never does again. */
const isWhole = (soFar: SoFar, staged: readonly Staged[]): boolean =>
  Object.values(soFar.document.objects).every(({ objectNo }) => {
    const table = staged.find((one) => one.objectNo === objectNo);
    return (
      table?.isOwn && (table.state === 'staging' || (table.state === 'ready' && isRead(soFar)))
    );
  });

/** Which tables of the document are staged, by their numbers, and which are too many or too wide. */
function sortedOut(heads: readonly TableHead[]): { begun: Set<number>; over: Set<number> } {
  const begun = new Set<number>();
  const over = new Set<number>();
  for (const { number, columns } of heads) {
    if (begun.has(number) || over.has(number)) continue;
    const isOver = columns.length > DOCUMENT_MAX.columns || begun.size === DOCUMENT_MAX.tables;
    (isOver ? over : begun).add(number);
  }
  return { begun, over };
}

// ---------- does an answer follow from those before ----------

const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const outlineOf = ({ pages, tables }: Pick<PartSoFar, 'pages' | 'tables'>) => [
  pages.map(({ page }) => page),
  tables.map(({ number, name, columns, page }) => [number, name, columns, page]),
];

/** The lines, tables, columns and notices of an answer or a part, and the characters of its names. */
function sizeOf(of: {
  lines: number;
  tables: readonly (TableHead | FoundTable)[];
  notices: readonly unknown[];
}): { items: number; names: number } {
  let items = of.lines + of.notices.length;
  let names = 0;
  for (const one of of.tables) {
    const { name, columns } = 'table' in one ? one.table : one;
    items += 1 + columns.length;
    names += columns.reduce((sum, column) => sum + column.length, name.length);
  }
  return { items, names };
}

/**
 * Whether `read` can be the answer that comes after what is stored; with a `position` the one that is
 * being written, given once more. The number of a page, a line and a table is given once only, and
 * a table that goes on has begun before with the same columns: else a reader could be asked without
 * end, or write one table into another.
 */
function follows(read: ReadDocument, soFar: SoFar | null): boolean {
  const position = soFar?.document.position;
  const parts = soFar?.parts ?? [];
  const before = position ? parts.slice(0, position.part - 1) : parts;
  const written = position ? parts.slice(position.part - 1) : [];

  if (soFar && soFar.document.format !== read.format) return false;
  if (position && written.length > 0) {
    const given = partsOf(read);
    const isAlike = written.every((part, i) => {
      const { lines } = given[i] ?? { lines: [] };
      return part.lines === lines.length && part.lastLine === (lines.at(-1)?.line ?? 0);
    });
    if (!isAlike || written.length > given.length) return false;
    const [first] = given as [DocumentPart];
    if (!isSame(outlineOf(asStored(first)), outlineOf(written[0] as PartSoFar))) return false;
    // The row that is next was there.
    const { table, row } = position;
    if (row > 0 && row >= (read.tables[table]?.table.rows.length ?? 0)) return false;
  }

  const lastPage = before.flatMap(({ pages }) => pages).at(-1)?.page;
  const [page] = read.pages;
  if (lastPage !== undefined && page && page.page !== lastPage + 1) return false;

  const lastLine = Math.max(0, ...before.map((part) => part.lastLine));
  if (read.lines[0] && read.lines[0].line <= lastLine) return false;
  const chars =
    before.reduce((sum, part) => sum + part.chars, 0) +
    read.lines.reduce((sum, { text }) => sum + text.length, 0);
  if (chars > READER_FIGURES.maxChars) return false;
  // Lines without a word, names and notices take room too, and no limit of the project counts them.
  const all = [...before, { ...read, lines: read.lines.length }].map(sizeOf);
  if (all.reduce((sum, { items }) => sum + items, 0) > OVER_ALL.items) return false;
  if (all.reduce((sum, { names }) => sum + names, 0) > OVER_ALL.names) return false;

  const heads = new Map(before.flatMap(({ tables }) => tables).map((head) => [head.number, head]));
  const marked = new Set(read.lines.filter((line) => line.maybeHidden).map(({ line }) => line));
  return read.tables.every(({ number, continues, table, places }) => {
    const begun = heads.get(number);
    if (continues ? !isSame(begun?.columns, asStored(table.columns)) : begun) return false;
    // A line that perhaps nobody sees stands in no table.
    return !places.some((row) => row.some((place) => place?.line && marked.has(place.line)));
  });
}

// ---------- a slice ----------

/** The answer of the reader, or an error as soon as the runner cuts the slice off. */
function untilCut<T>({ signal }: JobContext, answer: Promise<T>): Promise<T> {
  return new Promise((settle, reject) => {
    const cutOff = () => reject(new Error('intake.collect: cut off while the reader worked'));
    if (signal.aborted) return cutOff();
    signal.addEventListener('abort', cutOff, { once: true });
    answer.then(settle, reject).finally(() => signal.removeEventListener('abort', cutOff));
  });
}

/** The writes of one slice on one document. */
class Writer {
  readonly #at: SourceRead;
  readonly ids: DocumentAt & { runId: string };
  /** What the next commit has to find. */
  #seen: Awaited<ReturnType<typeof documentMark>>;
  readonly #since: number;
  /** For the person who waits: rows written by the run, and those known of so far. */
  done: number;
  total: number;

  constructor(at: SourceRead, seen: SoFar | null) {
    this.#at = at;
    this.ids = { projectId: at.run.projectId, sourceId: at.source.id, runId: at.run.id };
    this.#seen = { document: seen?.document ?? null, parts: seen?.parts.length ?? 0 };
    this.#since = at.passed();
    this.done = Number(at.cursor.done ?? 0);
    this.total = Math.max(this.done, Number(at.cursor.total ?? 0));
  }

  get document(): StoredDocument | null {
    return this.#seen.document;
  }

  /** The time for writing is over: counted from the answer of the reader, which may take 14 s. */
  get isOver(): boolean {
    const { passed, sliceMs, left } = this.#at;
    return passed() - this.#since >= sliceMs || left() < COMMIT_NEEDS_MS;
  }

  /** One commit; `rows`: how many of a table it writes. `isLast`: the source is through. */
  async commit(
    action: string,
    write: (tx: TenantWriteTx) => Promise<unknown>,
    more: { rows?: number; objectNo?: number; isLast?: boolean } = {},
  ): Promise<void> {
    const { ctx } = this.#at;
    const { ids } = this;
    const { rows = 0, isLast = false, ...detail } = more;
    const done = this.done + rows;
    this.#seen = await commitInSlice(ctx, {
      ...change(ctx.actor, action, 'source', ids.sourceId),
      authorize: async () => {},
      apply: async (tx) => {
        await touchStaging(tx, ids.projectId, ids.runId);
        if (!isSame(await documentMark(tx, ids), this.#seen)) throw new Moved();
        await waitsNoMore(tx, this.#at);
        await write(tx);
        const cursor = { ...(!isLast && { sourceId: ids.sourceId }), done, total: this.total };
        await saveCursor(tx, { ...ids, cursor });
        return documentMark(tx, ids);
      },
      audit: () => ({ ...ids, ...detail, rows }),
      events: () => [runChanged(ids.projectId, ids.runId, 'running')],
    });
    this.done = done;
  }
}

/** Reads on, from what the calls before gave (`soFar`) or from the start; `found` is what is stored. */
async function readOn(
  at: SourceRead,
  soFar: SoFar | null,
  found: SoFar | null,
): Promise<ReadAnswer> {
  const { ctx, source } = at;
  const store = objectStore();
  if (!store) throw new Error('intake: no object store is configured');
  const bytes = await store.read({ tenantId: ctx.tenantId, fileId: source.fileId });
  if (!bytes) return { state: 'failed', code: 'file_gone' };
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  // `resume` is of no use for other bytes.
  const before = soFar?.document.sha256 === sha256 ? soFar : null;
  const extension = extensionOf(source.name);
  const hint = extension === 'eml' ? 'eml' : /^html?$/.test(extension) ? 'html' : undefined;
  const answer = await untilCut(
    ctx,
    readWithReader({
      bytes,
      ...(hint && { hint }),
      ...(before?.document.resume && { resume: before.document.resume }),
      signal: ctx.signal,
    }),
  );
  if ('away' in answer) return { state: 'away' };
  if (!answer.ok) return { state: 'failed', code: answer.code };
  if (!follows(answer.document, before)) return CORRUPT;
  return writeAnswer(at, { ...answer, sha256 }, before, new Writer(at, found));
}

type Given = { document: ReadDocument; resume: StoredDocument['resume']; sha256: string };

/** Writes what the reader gave from where `before` stands, until the slice is over. */
async function writeAnswer(
  at: SourceRead,
  { document: read, resume, sha256 }: Given,
  before: SoFar | null,
  writer: Writer,
): Promise<ReadAnswer> {
  const { ctx, source, limits } = at;
  const { ids } = writer;
  const parts = partsOf(read);
  const start: DocumentPosition = before?.document.position ?? {
    part: (before?.parts.length ?? 0) + 1,
    table: 0,
    row: 0,
  };
  const heads = (before?.parts ?? []).slice(0, start.part - 1).flatMap(({ tables }) => tables);
  const { begun } = sortedOut([...heads, ...(parts[0]?.tables ?? [])]);

  /** The next row to write from `row` of `table` on; null when there is none. */
  const nextFrom = (table: number, row: number): DocumentPosition | null => {
    const found = read.tables[table];
    if (!found) return null;
    return begun.has(found.number) && row < found.table.rows.length
      ? { part: start.part, table, row }
      : nextTable(table + 1);
  };
  const nextTable = (from: number): DocumentPosition | null => {
    const table = read.tables.findIndex(
      ({ number, table: { rows } }, i) => i >= from && rows.length > 0 && begun.has(number),
    );
    return table < 0 ? null : { part: start.part, table, row: 0 };
  };
  /** Where the document then stands: at the next row, or at the end of this answer. */
  const standsAt = (position: DocumentPosition | null) =>
    position ? { position } : { position, resume };

  let next = nextFrom(start.table, start.row);
  const staged = await ctx.db.read((tx) => stagedIn(tx, ids));
  const tables = new Map(staged.map(({ objectNo, key, rows }) => [objectNo, { key, rows }]));
  const held = Object.values(before?.document.objects ?? {}).reduce(
    (sum, { objectNo }) => sum + (tables.get(objectNo)?.rows ?? 0),
    0,
  );
  const toCome = read.tables.reduce((sum, { number, table: { rows } }, i) => {
    if (!next || i < next.table || !begun.has(number)) return sum;
    return sum + rows.length - (i === next.table ? next.row : 0);
  }, 0);
  if (held + toCome > DOCUMENT_MAX.rows) return { state: 'failed', code: 'too_many_rows' };
  writer.total = writer.done + toCome;

  // The parts of this answer that are not written yet; the first one of all begins the document.
  for (let i = (before?.parts.length ?? 0) + 1 - start.part; i < parts.length; i++) {
    await writer.commit('document.part', async (tx) => {
      if (!before && i === 0) await beginAnew(tx, ids, sha256, read);
      await addPart(tx, ids, start.part + i, parts[i] as DocumentPart);
      await saveDocument(tx, ids, i + 1 === parts.length ? standsAt(next) : { position: start });
    });
    if (writer.isOver) return AGAIN;
  }

  while (next) {
    const here: DocumentPosition = next;
    const { number, table, places } = read.tables[here.table] as FoundTable;
    const id = `f${number}`;
    let object = writer.document?.objects[id];
    if (!object) {
      // A commit of its own. Cut off behind it, the table is found again by its key, still empty.
      const { objectNo, objectKey, done } = await beginTable(ctx, source, writer, table);
      if (!done) {
        if (writer.isOver) return AGAIN;
        continue;
      }
      object = { objectNo, columns: table.columns.map(nameOf) };
      tables.set(objectNo, { key: objectKey, rows: 0 });
    }
    const { objectNo, columns } = object;
    const { key, rows: written } = tables.get(objectNo) as { key: string; rows: number };
    const placed = (row: number) =>
      (places[row] as (Place | null)[]).map((place) => place && { place, from: 'text' });
    const to = pageEnd(
      table.rows.length,
      here.row,
      (row) => rowBytes(table.rows[row] as Cell[]) + Buffer.byteLength(JSON.stringify(placed(row))),
    );
    // As the lines are kept: a character for a character, since places count them.
    const rows = asStored(table.rows.slice(here.row, to));
    next = nextFrom(here.table, to);
    const stands = standsAt(next);
    await writer.commit(
      'document.page',
      async (tx) => {
        const page = await stagePage(tx, {
          ...ids,
          objectKey: key,
          table: { columns, rows },
          readIds: null,
          places: rows.map((_, i) => placed(here.row + i)),
          limits: await limitsOf(tx, ids, limits),
        });
        if ('refused' in page) throw new Refused(page.refused);
        if (page.rows !== written + rows.length) throw new Moved();
        const objects = writer.document?.objects ?? {};
        const noted = objects[id] ? {} : { objects: { ...objects, [id]: { objectNo, columns } } };
        await saveDocument(tx, ids, { ...stands, ...noted });
      },
      { objectNo, rows: rows.length },
    );
    tables.set(objectNo, { key, rows: written + rows.length });
    if (writer.isOver) return AGAIN;
  }
  // Given once more it holds less than when its writing began: going on would never end.
  if (writer.document?.position) return CORRUPT;
  return resume ? AGAIN : endSource(at, writer);
}

/** Begins the document, and with it all that an earlier reading of the source left. */
async function beginAnew(
  tx: TenantWriteTx,
  { projectId, sourceId }: DocumentAt,
  sha256: string,
  { format }: ReadDocument,
): Promise<void> {
  const own = 'tenant_id = $1::uuid and project_id = $2::uuid';
  const params = [tx.tenantId, projectId, sourceId];
  const uploaded = await tx.query(
    `select 1 from tenant.intake_sources where ${own} and id = $3::uuid and state = 'uploaded'`,
    params,
  );
  if (uploaded.length === 0) throw new Moved();
  await beginDocument(tx, { projectId, sourceId, sha256, format });
  // `beginObject` empties the one that is found again; the sweep takes the others.
  await tx.query(
    `update tenant.intake_objects set state = 'stale' where ${own} and source_id = $3::uuid`,
    params,
  );
}

/** Finds or makes the table of the staging for a found one, under a key nobody else has. */
async function beginTable(
  ctx: JobContext,
  source: SourceRead['source'],
  { ids, document }: Writer,
  table: FoundTable['table'],
) {
  const mine = new Set(Object.values(document?.objects ?? {}).map(({ objectNo }) => objectNo));
  const staged = await ctx.db.read((tx) => stagedIn(tx, ids));
  const name = `${source.name}: ${nameOf(table.name)}`;
  refuseCutOff(ctx);
  return beginObject(ctx.db, ctx.actor, {
    ...ids,
    objectKey: name,
    name,
    columns: table.columns.map(nameOf),
    // The rows of a `stale` one go all the same; another is empty, or a later run is filling it.
    empty: false,
    taken: staged.filter((one) => !one.isOwn || mine.has(one.objectNo)).map(({ key }) => key),
  });
}

/** The project's limits for a page: what an earlier reading of the source left will go. */
async function limitsOf(
  tx: TenantWriteTx,
  at: DocumentAt,
  given: SourceRead['limits'],
): Promise<SourceRead['limits']> {
  const old = (await stagedIn(tx, at)).filter(({ isOwn, state }) => isOwn && state === 'stale');
  const limits = intakeLimitsOf(given);
  return {
    [INTAKE_LIMITS.rows.key]: old.reduce((sum, { rows }) => sum + rows, limits.rows),
    [INTAKE_LIMITS.stagedBytes.key]: old.reduce(
      (sum, { bytes }) => sum + bytes,
      limits.stagedBytes,
    ),
  };
}

/** Ends the tables of a document that is read to its end, each in a commit, and then its source. */
async function endSource(at: SourceRead, writer: Writer): Promise<ReadAnswer> {
  const { ids } = writer;
  const { parts, staged } = await at.ctx.db.read(async (tx) => ({
    parts: (await documentSoFar(tx, ids))?.parts ?? [],
    staged: await stagedIn(tx, ids),
  }));
  const objects = Object.values(writer.document?.objects ?? {});
  for (const { objectNo } of objects) {
    const table = staged.find((one) => one.objectNo === objectNo);
    if (!table) return AGAIN;
    if (table.state === 'ready') continue;
    await writer.commit(
      'document.table_end',
      async (tx) => {
        const { state } = await endObject(tx, { ...ids, objectKey: table.key });
        if (state === 'stale') throw new Moved();
      },
      { objectNo },
    );
    if (writer.isOver) return AGAIN;
  }

  const { over } = sortedOut(parts.flatMap(({ tables }) => tables));
  // Neither the page nor a word of the reader: a code with its count.
  const notices = noticesOf([
    ...parts.flatMap((part) =>
      part.notices.map(({ code, count }) => ({ code, ...(count === undefined ? {} : { count }) })),
    ),
    ...(over.size > 0 ? [{ code: 'tables_over_limit', count: over.size }] : []),
  ]);
  await writer.commit(
    'document.end',
    async (tx) => {
      const now = await stagedIn(tx, ids);
      const isReady = ({ objectNo }: { objectNo: number }) =>
        now.some((one) => one.objectNo === objectNo && one.state === 'ready');
      if (!objects.every(isReady)) throw new Moved();
      // Begun in a reading that was cut, and not found again.
      await tx.query(
        `delete from tenant.intake_objects
          where tenant_id = $1::uuid and project_id = $2::uuid and source_id = $3::uuid
            and rows = 0`,
        [tx.tenantId, ids.projectId, ids.sourceId],
      );
      if (!(await hasLines(tx, ids))) await emptyLines(tx, ids);
      await sourceStaged(tx, at, await progressOf(tx, ids.runId), notices);
    },
    { isLast: true },
  );
  return { state: 'staged' };
}

// ---------- the reader ----------

async function readDocuments(at: SourceRead): Promise<ReadAnswer> {
  const { ctx, source, isFirst, left } = at;
  if (!at.features.includes('intake.documents')) return { state: 'later', code: 'documents_off' };
  const ids = { projectId: source.projectId, sourceId: source.id };
  const { found, staged } = await ctx.db.read(async (tx) => ({
    found: await documentSoFar(tx, ids),
    staged: await stagedIn(tx, ids),
  }));
  // With a table out of date the document is read from its start.
  const soFar = found && isWhole(found, staged) ? found : null;
  try {
    if (soFar && isRead(soFar)) return await endSource(at, new Writer(at, soFar));
    if (!hasOutsideReader()) return { state: 'later', code: 'reader_unavailable' };
    if (!isFirst) return AGAIN;
    if (left() < READER_NEEDS_MS) return { state: 'short' };
    return await oneInMemory(() => readOn(at, soFar, found));
  } catch (error) {
    if (error instanceof Refused) return { state: 'failed', code: error.message };
    if (isRefusedResume(error)) return CORRUPT;
    // The next slice sees what became of it.
    if (error instanceof Moved || isOutOfDate(error)) return AGAIN;
    throw error;
  }
}

/** The check of the table refused a `resume`: numbers can be far longer in `jsonb` than in JSON. */
function isRefusedResume(error: unknown): boolean {
  const { code, constraint_name: name } = (error ?? {}) as Record<string, unknown>;
  return code === '23514' && name === 'intake_documents_resume_check';
}
const isOutOfDate = (error: unknown): boolean =>
  error instanceof IntakeConflictError && error.reason.startsWith('object_');

/** Sets who reads the files `SOURCE_TYPES` gives to `documents`. */
export function registerDocumentReader(): void {
  registerReader('documents', readDocuments);
}
