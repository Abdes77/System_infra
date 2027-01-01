// Exact reading of documents in the collect (track TIMPU, TIMPUS03a; autobuild/SPEC.md Q40.472 as
// changed by autobuild/CORRECTIONS.md 1, 2, 7, 9, 18 and 19): what the outside reader found stands in
// the staging with its places, a reading cut anywhere ends as one that was not, a document nobody can
// read now stays, and a reader that lies ends its document and nothing else.
//
// The reader is the stand-in: the real parsers where they are what is tested, else a script. Slices
// are run by hand, with a clock of the test's own where time counts; nothing here waits.
import { commitChange, getTenantDb, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type {
  DocErrorCode,
  DocLine,
  DocPage,
  DocResult,
  DocResume,
  FoundTable,
  ReadDocument,
} from '@erp/intake-docs';
import {
  borderDocuments,
  documentBytes,
  type ExpectedDocument,
  madeUpDocuments,
} from '@erp/intake-docs/testing';
import type { JobContext, JobResult } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { strToU8, zipSync } from 'fflate';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PdfWriter, write } from '../../../intake-docs/test/pdf-write.ts';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import {
  AWAY_SECONDS,
  AWAY_TRIES,
  PAGE_BYTES,
  READ_BUSY_SECONDS,
  SHORT_TRIES,
} from '../../src/intake/collect.ts';
import { DOCUMENT_MAX, READER_NEEDS_MS } from '../../src/intake/document-collect.ts';
import { type OutsideReader, setOutsideReader } from '../../src/intake/document-reader.ts';
import { deleteDocuments, PART_LINES } from '../../src/intake/document-store.ts';
import { STAGE_PAGE_ROWS } from '../../src/intake/stage.ts';
import { COLLECT_JOB, markStagingStale } from '../../src/intake/store.ts';
import { addSource } from '../../src/intake/uploads.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { type IntakeCollectOptions, runIntakeCollect } from '../../src/jobs/intake-collect.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import type { Workspace } from '../procedures/support.ts';
import { realReader, type Scripted, scriptedReader } from './document-stand-in.ts';
import { call, inChange, intakeWorkspace, logOf, okOf, sql } from './support.ts';

/** How often the bytes of a file were fetched. */
const stored = vi.hoisted(() => ({ reads: 0 }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return {
    ...real,
    objectStore: () => {
      const local = real.objectStore();
      if (!local) return local;
      const read: typeof local.read = (ref) => {
        stored.reads++;
        return local.read(ref);
      };
      return { ...local, read };
    },
  };
});

/** The start of the reading process while the whole suite runs (docs/DECISIONS.md). */
const SPAWN_TIMEOUT = 70_000;

const ACTOR = { userId: null, staffId: null, requestId: 'document-collect-test' };
let ws: Workspace;

const override = (features: Record<string, boolean>, limits: Record<string, number> = {}) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set features = features || $2::jsonb, limits = $3::jsonb
        where tenant_id = $1::uuid`,
      [
        ws.tenantId,
        JSON.stringify(features),
        JSON.stringify({ 'intake.projects': 1000, ...limits }),
      ],
    ),
  );

beforeAll(async () => {
  useLocalStore();
  ws = await intakeWorkspace(['intake.documents']);
  resetJobs();
  registerServerJobs();
}, 240_000);
beforeEach(() => override({ 'intake.documents': true }));
afterEach(() => {
  setOutsideReader(null);
});
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    for (const table of ['failures', 'due']) {
      await c.query(`delete from jobs.${table} where tenant_id = $1::uuid`, [ws.tenantId]);
    }
  });
  resetJobs();
  vi.unstubAllEnvs();
  await closeConnections();
}, 30_000);

// ---------- a project and its run ----------

type File = [name: string, content: string | Uint8Array];
async function project(...files: File[]): Promise<string> {
  const made = await call(ws, ws.members.admin.session, 'intake.projects.create', { name: 'Move' });
  const { projectId } = okOf(made);
  for (const file of files) await add(projectId, file);
  return projectId;
}
const add = async (projectId: string, [name, content]: File): Promise<string> =>
  (
    await addSource(getTenantDb(ws.tenantId), ACTOR, {
      projectId,
      name,
      bytes: typeof content === 'string' ? bytesOf(content) : content,
      limits: {},
      documents: true,
    })
  ).sourceId;
const start = async (projectId: string): Promise<string> =>
  okOf(await call(ws, ws.members.admin.session, 'intake.collect.start', { projectId })).runId;

function contextOf(runId: string, over: Partial<JobContext> = {}): JobContext {
  const db = getTenantDb(ws.tenantId);
  const id = newId();
  return {
    job: COLLECT_JOB,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: { id, topic: `job.${COLLECT_JOB}`, payload: { runId }, createdAt: new Date() },
    idempotencyKey: `${COLLECT_JOB}:${id}`,
    commit: (change) => commitChange(db, change),
    ...over,
  };
}
const slice = (runId: string, options: IntakeCollectOptions = {}, over?: Partial<JobContext>) =>
  runIntakeCollect(contextOf(runId, over), options);

const secondsOf = (result: JobResult): number | null =>
  result ? (result.again.afterSeconds ?? 0) : null;
/** Runs slices to the end of the run and answers the seconds each asked for; `null` ends it. */
async function drive(runId: string, options: IntakeCollectOptions = {}): Promise<number[]> {
  const waits: number[] = [];
  for (;;) {
    const seconds = secondsOf(await slice(runId, options));
    if (seconds === null) return waits;
    waits.push(seconds);
    if (waits.length > 200) throw new Error('the collect does not come to an end');
  }
}

interface RunNow {
  state: string;
  error: string | null;
  cursor: Record<string, unknown>;
  progress: Record<string, unknown>;
}
const runNow = async (runId: string): Promise<RunNow> =>
  (
    await sql<RunNow>(
      ws,
      `select state, error_code as error, cursor, progress from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    )
  )[0] as RunNow;
async function collect(projectId: string, options: IntakeCollectOptions = {}): Promise<RunNow> {
  const runId = await start(projectId);
  await drive(runId, options);
  return runNow(runId);
}
const DONE = { state: 'done', error: null };

// ---------- what a project holds ----------

interface SourceNow {
  name: string;
  state: string;
  error: string | null;
  notices: { code: string; count?: number }[];
  /** The status of its file: `clean`, or `failed` when it was dropped. */
  file: string | null;
}
const sourcesOf = (projectId: string) =>
  sql<SourceNow>(
    ws,
    `select s.name, s.state, s.error_code as error, s.notices, f.status as file
       from tenant.intake_sources s
       left join tenant.file_objects f
         on f.tenant_id = s.tenant_id and f.id = s.file_id and f.deleted_at is null
      where s.tenant_id = $1::uuid and s.project_id = $2::uuid order by s.created_at, s.id`,
    [projectId],
  );
const endsOf = async (projectId: string) =>
  (await sourcesOf(projectId)).map(({ name, state, error }) => [name, state, error]);

interface TableNow {
  key: string;
  name: string;
  state: string;
  columns: string[];
  rows: (string | null)[][];
  places: unknown[];
}
/** The tables with their rows in order; the counts of each are compared with its rows. */
async function tablesOf(projectId: string): Promise<TableNow[]> {
  const found = await sql<TableNow & { n: number; sizes: boolean; readIds: number }>(
    ws,
    `select o.object_key as key, o.name, o.state, o.columns, o.rows as n,
            coalesce(r.rows, '[]') as rows, coalesce(r.places, '[]') as places,
            o.bytes = coalesce(r.bytes, 0) as sizes, coalesce(r.ids, 0)::int as "readIds"
       from tenant.intake_objects o
       left join lateral (
         select jsonb_agg(cells order by row_no) as rows, jsonb_agg(places order by row_no) as places,
                sum(octet_length(cells::text) + octet_length(places::text)) as bytes,
                count(read_id) as ids
           from tenant.intake_rows r where r.tenant_id = o.tenant_id
            and r.project_id = o.project_id and r.object_no = o.object_no) r on true
      where o.tenant_id = $1::uuid and o.project_id = $2::uuid order by o.object_no`,
    [projectId],
  );
  return found.map(({ n, sizes, readIds, ...table }) => {
    expect([n, readIds], `rows of ${table.key}`).toEqual([table.rows.length, 0]);
    if (table.key.includes('.pdf') || table.key.includes('.html')) expect(sizes).toBe(true);
    return table;
  });
}
const partsOf = (projectId: string) =>
  sql<{ pages: DocPage[]; lines: DocLine[]; tables: { number: number }[]; notices: unknown[] }>(
    ws,
    `select part_no as part, pages, lines, tables, notices from tenant.intake_document_parts
      where tenant_id = $1::uuid and project_id = $2::uuid order by source_id, part_no`,
    [projectId],
  );
const documentsOf = (projectId: string) =>
  sql<{ resume: unknown; position: unknown; format: string; sha256: string }>(
    ws,
    `select resume, position, format, sha256 from tenant.intake_documents
      where tenant_id = $1::uuid and project_id = $2::uuid order by source_id`,
    [projectId],
  );
/** All that a collect leaves, with nothing that differs from one project to the next. */
const everythingOf = async (projectId: string) => ({
  tables: await tablesOf(projectId),
  sources: await sourcesOf(projectId),
  parts: await partsOf(projectId),
  documents: await documentsOf(projectId),
});

// ---------- what the scripted reader gives ----------

const page = (number: number, kind: DocPage['kind'] = 'text'): DocPage => ({
  page: number,
  kind,
  width: 600,
  height: 800,
});
const line = (number: number, text = `line ${number}`, more: Partial<DocLine> = {}): DocLine => ({
  line: number,
  page: 1,
  text,
  role: 'text',
  ...more,
});
/** `count` lines with the same text, from number `from` on. */
const linesOf = (count: number, from = 1, text = 'x'): DocLine[] =>
  Array.from({ length: count }, (_, i) => line(from + i, text));
/** A table of `rows` rows whose cells say where they stand, from row `from` on. */
function table(
  number: number,
  rows: number,
  more: { from?: number; continues?: true; name?: string; columns?: string[]; page?: number } = {},
): FoundTable {
  const { from = 0, name = `Table ${number}`, columns = ['Id', 'Name'], page: on = 1 } = more;
  const all = Array.from({ length: rows }, (_, i) => from + i);
  return {
    number,
    ...(more.continues && { continues: true }),
    table: { name, columns, rows: all.map((r) => columns.map((_, c) => `${number}.${r}.${c}`)) },
    places: all.map((row) =>
      columns.map((_, column) => ({ page: on, cell: { table: number, row, column } })),
    ),
    page: on,
  };
}
const document = (over: Partial<ReadDocument> = {}): ReadDocument => ({
  format: 'pdf',
  pages: [page(1)],
  lines: [],
  tables: [],
  attachments: [],
  notices: [],
  ...over,
});
const gives = (
  over: Partial<ReadDocument> = {},
  resume: DocResume | null = null,
): { gives: DocResult } => ({ gives: { ok: true, document: document(over), resume } });
const html = (over: Partial<ReadDocument> = {}) => gives({ format: 'html', ...over });
/** The bytes of a document that is not in `reads`, and what it gives: a table of a name they have. */
const SMALL = '%PDF-small';
const SMALL_ANSWER = gives({ tables: [table(1, 2)] }).gives;
/** Answers as `reads` says by the page that is asked for, as often as it is asked. */
function pagedReader(reads: Record<number, { gives: DocResult }>) {
  const asked: number[] = [];
  const reader: OutsideReader = {
    async read({ bytes, resume }) {
      const from = Number(resume?.page ?? 1);
      if (new TextDecoder().decode(bytes) === SMALL) return structuredClone(SMALL_ANSWER);
      asked.push(from);
      return structuredClone(reads[from] as { gives: DocResult }).gives;
    },
    draw: () => Promise.reject(new Error('nothing is drawn')),
  };
  setOutsideReader(reader);
  return { asked };
}
const use = (...reads: Scripted<DocResult>[]) => {
  const reader = scriptedReader(reads);
  setOutsideReader(reader);
  return reader;
};
const at = (number: number, more: Record<string, unknown> = {}): DocResume => ({
  v: 1,
  page: number,
  ...more,
});

/** A PDF of three calls: a table over all of them, two of one name, an empty one, other lines. */
const THREE_CALLS = {
  1: gives(
    {
      lines: [line(1, 'Prices', { role: 'heading' })],
      tables: [table(1, 3), table(2, 2, { name: 'Same' }), table(3, 0, { name: 'Nothing' })],
      notices: [{ code: 'hidden_text', page: 1, count: 4, detail: 'Ada Lovelace' }],
    },
    at(2),
  ),
  2: gives(
    {
      pages: [page(2), page(3, 'picture')],
      lines: [line(2), line(3, 'perhaps hidden', { maybeHidden: true })],
      tables: [
        table(1, 2, { from: 3, continues: true, page: 2 }),
        table(4, 1, { name: 'Same', page: 2 }),
      ],
      notices: [{ code: 'page_unread', page: 3 }],
    },
    at(4),
  ),
  3: null as never,
  4: gives({
    pages: [page(4)],
    lines: [line(7)],
    tables: [table(1, 1, { from: 5, continues: true, page: 4 })],
    notices: [
      { code: 'page_unread', page: 4 },
      { code: 'hidden_text', page: 4, count: 3 },
    ],
  }),
};

// ---------- the real parsers ----------

/** The stand-in that reads for real; what it gave is kept. */
function useReal(): DocResult[] {
  const given: DocResult[] = [];
  const real = realReader();
  setOutsideReader({
    ...real,
    async read(input) {
      const answer = await real.read(input);
      given.push(structuredClone(answer));
      return answer;
    },
  });
  return given;
}
const documentsGiven = (given: DocResult[]): ReadDocument[] =>
  given.map((answer) => (answer.ok ? answer.document : expect.fail(answer.code)));
const SIX = 1e6;
/** As the port rounds a box. */
const roundedPlace = (place: FoundTable['places'][number][number]) =>
  place && {
    place: {
      ...place,
      ...(place.box && {
        box: Object.fromEntries(
          Object.entries(place.box).map(([side, n]) => [side, Math.round(n * SIX) / SIX]),
        ),
      }),
    },
    from: 'text',
  };

const madeUp = (id: string): ExpectedDocument =>
  madeUpDocuments().find((one) => one.id === id) as ExpectedDocument;

describe('documents read with the real parsers', () => {
  it.each([
    ...borderDocuments().map((one) => [one.id, one] as const),
    ...['clean-07', 'clean-09', 'text-16'].map((id) => [id, madeUp(id)] as const),
  ])(
    '%s: every row and every place in the staging, other lines in the parts',
    async (id, expected) => {
      const given = useReal();
      const name = `${id}.${expected.format}`;
      const projectId = await project([name, documentBytes(expected)]);
      expect(await collect(projectId)).toMatchObject(DONE);

      const read = documentsGiven(given);
      // Those of the borders have more than 25 pages, and their table goes over the end of a call.
      expect(given.length).toBe(id.startsWith('border') ? 2 : 1);
      const tables = await tablesOf(projectId);
      // The e-mail has its rows in its sentences: nothing for a parser.
      const found = expected.group === 'clean' ? expected.tables : [];
      expect(tables.map(({ columns, rows }) => ({ columns, rows }))).toEqual(
        found.map(({ table: { columns, rows } }) => ({ columns, rows })),
      );
      const first = read.flatMap((one) => one.tables).filter(({ continues }) => !continues);
      expect(tables.map(({ name: shown, state }) => [shown, state])).toEqual(
        first.map((one) => [`${name}: ${one.table.name}`, 'ready']),
      );
      expect(tables.flatMap(({ places }) => places)).toEqual(
        read
          .flatMap((one) => one.tables)
          .flatMap(({ places }) => places.map((row) => row.map(roundedPlace))),
      );
      const parts = await partsOf(projectId);
      expect(parts.map(({ pages }) => pages)).toEqual(read.map(({ pages }) => pages));
      expect(parts.flatMap(({ lines }) => lines.map(({ text }) => text))).toEqual(
        read.flatMap(({ lines }) => lines.map(({ text }) => text)),
      );
      expect(await endsOf(projectId)).toEqual([[name, 'staged', null]]);
      expect(await documentsOf(projectId)).toMatchObject([{ resume: null, position: null }]);
    },
    SPAWN_TIMEOUT,
  );

  it(
    'hidden text of a PDF, a Word file and a web page is in no table, column or name',
    async () => {
      useReal();
      const rows = [
        ['Item', 'Price'],
        ['Hose', '5'],
        ['Rake', '7'],
        ['Spade', '9'],
      ];
      const seen = rows.flatMap((row, r) =>
        row.map((text, c) => write(text, 100 + 100 * c, 200 - 20 * r)),
      );
      const pdf = new PdfWriter()
        .page(
          [
            write('SECRET', 100, 230, '3 Tr', 16),
            ...seen,
            write('SECRET', 100, 120, '3 Tr'),
            write('6', 200, 120, '3 Tr'),
            write('SECRET', 300, 200, '3 Tr'),
          ].join(''),
        )
        .bytes();
      const cell = (text: string, look = '') =>
        `<w:tc><w:p><w:r><w:rPr>${look}</w:rPr><w:t>${text}</w:t></w:r></w:p></w:tc>`;
      const hidden = '<w:vanish/>';
      const body = [
        `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:rPr>${hidden}</w:rPr><w:t>SECRET</w:t></w:r></w:p>`,
        '<w:tbl><w:tblPr/>',
        ...rows.map((row) => `<w:tr>${row.map((text) => cell(text)).join('')}</w:tr>`),
        `<w:tr><w:trPr><w:hidden/></w:trPr>${cell('SECRET', hidden)}${cell('6', hidden)}</w:tr>`,
        '</w:tbl><w:p/>',
      ].join('');
      const web = [
        '<h1 hidden>SECRET</h1><table>',
        ...rows.map((row, r) => {
          const tag = r === 0 ? 'th' : 'td';
          return `<tr>${row.map((text) => `<${tag}>${text}<i hidden>SECRET</i></${tag}>`).join('')}</tr>`;
        }),
        '<tr style="display:none"><td>SECRET<td>6</tr></table>',
      ].join('');
      const projectId = await project(
        ['list.pdf', pdf],
        ['list.docx', wordFile(body)],
        ['list.html', web],
      );
      expect(await collect(projectId)).toMatchObject(DONE);
      const tables = await tablesOf(projectId);
      expect(tables.map(({ columns, rows: cells }) => [columns, ...cells])).toEqual([
        rows,
        rows,
        rows,
      ]);
      expect(JSON.stringify(await everythingOf(projectId))).not.toContain('SECRET');
      for (const { name, state, notices } of await sourcesOf(projectId)) {
        expect([name, state], JSON.stringify(notices)).toEqual([name, 'staged']);
        expect(notices.find(({ code }) => code === 'hidden_text')?.count).toBeGreaterThan(5);
      }
    },
    SPAWN_TIMEOUT,
  );
});

function wordFile(body: string): Uint8Array {
  const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const packed = 'http://schemas.openxmlformats.org/package/2006';
  const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';
  const relation =
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';
  return zipSync({
    '[Content_Types].xml': strToU8(
      `<Types xmlns="${packed}/content-types"><Override PartName="/word/document.xml" ContentType="${type}"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      `<Relationships xmlns="${packed}/relationships"><Relationship Id="r" Type="${relation}" Target="word/document.xml"/></Relationships>`,
    ),
    'word/document.xml': strToU8(
      `<w:document xmlns:w="${word}"><w:body>${body}</w:body></w:document>`,
    ),
  });
}

// ---------- nobody there to read it ----------

const CSV: File = ['good.csv', 'Key,Town\n1,Oslo\n'];

describe('a document that cannot be read now', () => {
  it('without a reader stays with its file and says so, the others are read; it is read later', async () => {
    const projectId = await project(['a.pdf', '%PDF-a'], CSV, ['b.html', '<p>b']);
    const runId = await start(projectId);
    expect(await drive(runId)).toEqual([]);
    expect(await runNow(runId)).toMatchObject(DONE);
    const waits = { state: 'uploaded', error: 'reader_unavailable', file: 'clean' };
    expect(await sourcesOf(projectId)).toMatchObject([waits, { state: 'staged' }, waits]);

    // Alone they end the run, with the reason and not as files that cannot be read.
    expect(await collect(projectId)).toMatchObject({
      state: 'failed',
      error: 'reader_unavailable',
    });

    use(gives({ tables: [table(1, 2)] }), html({ tables: [table(1, 1)] }));
    const later = await start(projectId);
    expect((await sourcesOf(projectId)).map(({ error }) => error)).toEqual([null, null, null]);
    await drive(later);
    expect(await runNow(later)).toMatchObject(DONE);
    expect(await endsOf(projectId)).toEqual([
      ['a.pdf', 'staged', null],
      ['good.csv', 'staged', null],
      ['b.html', 'staged', null],
    ]);
    expect((await tablesOf(projectId)).map(({ key, rows }) => [key, rows.length])).toEqual([
      ['good', 1],
      ['a.pdf: Table 1', 2],
      ['b.html: Table 1', 1],
    ]);
  });

  it('away five times and then back: asked again each minute, the other files first', async () => {
    const away = { rejects: new Error('no machine for Ada') };
    const reader = use(
      ...Array<typeof away>(AWAY_TRIES).fill(away),
      gives({ tables: [table(1, 1)] }),
    );
    const projectId = await project(['a.pdf', '%PDF-a'], CSV);
    const runId = await start(projectId);
    expect(secondsOf(await slice(runId))).toBe(AWAY_SECONDS);
    expect(await endsOf(projectId)).toEqual([
      ['a.pdf', 'uploaded', null],
      ['good.csv', 'staged', null],
    ]);
    expect(await drive(runId)).toEqual(Array(AWAY_TRIES - 1).fill(AWAY_SECONDS));
    expect(reader.reads).toHaveLength(AWAY_TRIES + 1);
    const run = await runNow(runId);
    expect(run).toMatchObject(DONE);
    expect(run.progress).not.toHaveProperty('waiting');
    expect(await endsOf(projectId)).toEqual([
      ['a.pdf', 'staged', null],
      ['good.csv', 'staged', null],
    ]);
  });

  it('away a sixth time it is as without a reader, for each document by itself', async () => {
    const reader = use();
    const projectId = await project(['a.pdf', '%PDF-a'], ['b.pdf', '%PDF-b']);
    const runId = await start(projectId);
    const waits = await drive(runId);
    expect(waits.filter((seconds) => seconds === AWAY_SECONDS)).toHaveLength(AWAY_TRIES);
    expect(reader.reads).toHaveLength(2 * (AWAY_TRIES + 1));
    expect(await runNow(runId)).toMatchObject({ state: 'failed', error: 'reader_unavailable' });
    expect(await sourcesOf(projectId)).toMatchObject([
      { state: 'uploaded', error: 'reader_unavailable', file: 'clean' },
      { state: 'uploaded', error: 'reader_unavailable', file: 'clean' },
    ]);
  });

  it('the feature switched off since: `documents_off`, also halfway; switched on it goes on', async () => {
    const { asked } = pagedReader(THREE_CALLS);
    const projectId = await project(['a.pdf', '%PDF-a']);
    const runId = await start(projectId);
    await slice(runId);
    await override({ 'intake.documents': false });
    await drive(runId);
    expect(await runNow(runId)).toMatchObject({ state: 'failed', error: 'documents_off' });
    expect(await sourcesOf(projectId)).toMatchObject([
      { state: 'uploaded', error: 'documents_off', file: 'clean' },
    ]);
    await override({ 'intake.documents': true });
    expect(await collect(projectId)).toMatchObject(DONE);
    expect(asked).toEqual([1, 2, 4]);
    expect((await tablesOf(projectId))[0]?.rows).toHaveLength(6);
  });
});

describe('the time of a slice', () => {
  it('behind a good file, with a reader that takes 14 s: called as the first work of a slice', async () => {
    let now = 0;
    const calls: number[] = [];
    let sliceBegan = 0;
    setOutsideReader({
      async read({ resume }) {
        calls.push(now - sliceBegan);
        now += 14_000;
        return resume
          ? gives({ pages: [page(2)], tables: [table(1, 2, { from: 2, continues: true })] }).gives
          : gives({ tables: [table(1, 2)] }, at(2)).gives;
      },
      draw: () => Promise.reject(new Error('nothing is drawn')),
    });
    const projectId = await project(CSV, ['a.pdf', '%PDF-a']);
    const runId = await start(projectId);
    const callsAt: number[] = [];
    for (;;) {
      sliceBegan = now;
      const seconds = secondsOf(await slice(runId, { clock: () => now }));
      expect(now - sliceBegan).toBeLessThan(20_000);
      callsAt.push(calls.length);
      if (seconds === null) break;
      expect(seconds).toBe(0);
    }
    // The file of tables alone, then a call a slice.
    expect(callsAt).toEqual([0, 1, 2]);
    expect(calls).toEqual([0, 0]);
    expect(await runNow(runId)).toMatchObject(DONE);
    expect((await tablesOf(projectId)).map(({ rows }) => rows.length)).toEqual([1, 4]);
  });

  it('is what the runner leaves it: 18 s are enough, less is not, and the bytes stay where they are', async () => {
    const reader = use(gives({ tables: [table(1, 1)] }));
    const projectId = await project(['a.pdf', '%PDF-a']);
    const runId = await start(projectId);
    const withLeft = (ms: number) => {
      const real = Date.now();
      return slice(runId, { clock: () => real }, { deadline: new Date(Date.now() + ms) });
    };
    for (let n = 1; n < SHORT_TRIES; n++) {
      expect(secondsOf(await withLeft(READER_NEEDS_MS - 100))).toBe(0);
      // The scanner looked at the file in the first slice.
      if (n === 1) stored.reads = 0;
    }
    expect([reader.reads.length, stored.reads]).toEqual([0, 0]);
    // Enough once: the count begins anew, and here the document is read.
    expect(await withLeft(READER_NEEDS_MS + 500)).toBeUndefined();
    expect(reader.reads).toHaveLength(1);
    expect(await runNow(runId)).toMatchObject(DONE);
  });

  it('a run of the job with 12 s reads no document, and ends', async () => {
    const reader = use(gives({ tables: [table(1, 1)] }));
    const projectId = await project(['a.pdf', '%PDF-a'], CSV);
    // The events of the runs that other tests worked on by hand.
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
    );
    const runId = await start(projectId);
    const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId], timeLimitMs: 12_000 });
    const outcomes = ran.filter(({ job }) => job === COLLECT_JOB).map(({ outcome }) => outcome);
    expect(outcomes).toEqual([...Array(SHORT_TRIES - 1).fill('again'), 'done']);
    expect(reader.reads).toHaveLength(0);
    expect(await runNow(runId)).toMatchObject(DONE);
    expect(await sourcesOf(projectId)).toMatchObject([
      { state: 'uploaded', error: 'reader_no_time', file: 'clean' },
      { state: 'staged', error: null },
    ]);
  });

  it('one document at a time in a process, and a call that never ends is let go at the limit', async () => {
    const [first, second] = [await project(['a.pdf', '%PDF-a']), await project(CSV)];
    const [one, other] = [await start(first), await start(second)];
    const cut = new AbortController();
    let called: () => void = () => {};
    const isCalled = new Promise<void>((resolve) => {
      called = resolve;
    });
    setOutsideReader({
      read: () => {
        called();
        return new Promise(() => {});
      },
      draw: () => Promise.reject(new Error('nothing is drawn')),
    });
    const hanging = slice(one, {}, { signal: cut.signal });
    await isCalled;
    expect(secondsOf(await slice(other))).toBe(READ_BUSY_SECONDS);
    cut.abort();
    await expect(hanging).rejects.toThrow('cut off');
    expect(await slice(other)).toBeUndefined();
    // Nothing of the call was taken for an answer.
    expect(await endsOf(first)).toEqual([['a.pdf', 'uploaded', null]]);
    use(gives({ tables: [table(1, 1)] }));
    await drive(one);
    expect(await endsOf(first)).toEqual([['a.pdf', 'staged', null]]);
  });
});

// ---------- cut and gone on ----------

/** Refuses the commit of a slice with this number, once. */
function killer() {
  let commits = 0;
  let dies = 0;
  const actions: string[] = [];
  const undo = registerPreCommitCheck(async (change) => {
    if (!change.actor.requestId.startsWith('job:')) return;
    if (++commits === dies) throw new Error('killed');
    actions.push(change.action);
  });
  return {
    undo,
    actions,
    /** The next commits: the one with this number dies. */
    at(n: number) {
      commits = 0;
      dies = n;
    },
    get isDue() {
      return commits < dies;
    },
  };
}

describe('a reading cut anywhere', () => {
  const FILES: File[] = [
    ['a.pdf', '%PDF-a'],
    ['a.pdf', SMALL],
  ];

  it.each([
    ['in the same run', false],
    ['in a new run', true],
  ])(
    'goes on %s without a row lost or doubled, whichever commit dies',
    async (_, isNewRun) => {
      pagedReader(THREE_CALLS);
      const whole = await project(...FILES);
      expect(await collect(whole)).toMatchObject(DONE);
      const expected = await everythingOf(whole);
      expect(expected.tables.map(({ key, rows }) => [key, rows.length])).toEqual([
        ['a.pdf: Table 1', 6],
        ['a.pdf: Same', 2],
        ['a.pdf: Same_2', 1],
        ['a.pdf: Table 1_2', 2],
      ]);

      const kill = killer();
      try {
        let kills = 0;
        for (let n = 1; ; n++) {
          const projectId = await project(...FILES);
          let runId = await start(projectId);
          kill.at(n);
          try {
            await drive(runId, { sliceMs: n % 2 === 0 ? 0 : 12_000 });
          } catch (error) {
            expect(error).toMatchObject({ message: 'killed' });
            kills++;
            if (isNewRun) {
              await sql(
                ws,
                `update tenant.intake_runs set state = 'failed', finished_at = now()
                where tenant_id = $1::uuid and id = $2::uuid`,
                [runId],
              );
              const left = (await sourcesOf(projectId)).some(({ state }) => state === 'uploaded');
              if (!left) continue;
              runId = await start(projectId);
            }
            await drive(runId);
          }
          expect(await everythingOf(projectId), `the commit ${n}`).toEqual(expected);
          expect(await runNow(runId)).toMatchObject(DONE);
          if (kill.isDue) break;
        }
        // Every kind of commit was one of them.
        expect(kills).toBeGreaterThan(20);
        expect(new Set(kill.actions)).toEqual(
          new Set([
            ...['intake.run.take_up', 'intake.file.clean', 'intake.document.part'],
            ...['intake.table.begin', 'intake.document.page', 'intake.document.table_end'],
            ...['intake.document.end', 'intake.run.progress', 'intake.run.end'],
          ]),
        );
      } finally {
        kill.undo();
      }
    },
    240_000,
  );

  it('goes on in the call it was in: nothing before it is asked for again', async () => {
    const { asked } = pagedReader(THREE_CALLS);
    const projectId = await project(['a.pdf', '%PDF-a']);
    const runId = await start(projectId);
    // A commit a slice: two of the first call are asked for again with each of its commits.
    await drive(runId, { sliceMs: 0 });
    expect(asked).toEqual([...asked].sort());
    expect(new Set(asked)).toEqual(new Set([1, 2, 4]));
    expect((await tablesOf(projectId)).map(({ rows }) => rows.length)).toEqual([6, 2, 1]);
  });

  it('a table begun and never found again goes with the end of its source', async () => {
    pagedReader({ 1: gives({ tables: [table(1, 2)] }) });
    const kill = killer();
    try {
      const projectId = await project(['a.pdf', '%PDF-a']);
      const runId = await start(projectId);
      // Taken up, scanned, the part, the table: its rows are the fifth.
      kill.at(5);
      await expect(drive(runId)).rejects.toThrow('killed');
      expect(kill.actions.at(-1)).toBe('intake.table.begin');
      expect(await tablesOf(projectId)).toMatchObject([{ state: 'staging', rows: [] }]);
      // Read from the start meanwhile, with a table of another name.
      await inChange(ws, (tx) => deleteDocuments(tx));
      pagedReader({ 1: gives({ tables: [table(1, 2, { name: 'Other' })] }) });
      await drive(runId);
      expect((await tablesOf(projectId)).map(({ key }) => key)).toEqual(['a.pdf: Other']);
    } finally {
      kill.undo();
    }
  });

  it('a text of more lines than one part holds is written once', async () => {
    const lines = Array.from({ length: 2 * PART_LINES + 1 }, (_, i) => line(i + 1, 'x'));
    const reader = use(gives({ lines, tables: [table(1, 1)] }));
    const kill = killer();
    try {
      const projectId = await project(['a.pdf', '%PDF-a']);
      const runId = await start(projectId);
      kill.at(4);
      await expect(drive(runId)).rejects.toThrow('killed');
      await drive(runId);
      expect(reader.reads).toHaveLength(2);
      const parts = await partsOf(projectId);
      expect(parts.map(({ lines: of }) => [of[0]?.line, of.length])).toEqual([
        [1, PART_LINES],
        [PART_LINES + 1, PART_LINES],
        [2 * PART_LINES + 1, 1],
      ]);
      expect((await tablesOf(projectId))[0]?.rows).toHaveLength(1);
    } finally {
      kill.undo();
    }
  }, 60_000);

  it('one table of 20,000 rows and 25 columns, killed between two pages', async () => {
    const columns = Array.from({ length: 25 }, (_, i) => `Column ${i + 1}`);
    const large = table(1, DOCUMENT_MAX.rows, { columns });
    const reader = use(html({ tables: [large] }));
    const kill = killer();
    try {
      const projectId = await project(['large.html', '<table>']);
      const runId = await start(projectId);
      kill.at(7);
      await expect(drive(runId)).rejects.toThrow('killed');
      expect(kill.actions.at(-1)).toBe('intake.document.page');
      await drive(runId);
      expect(await runNow(runId)).toMatchObject({
        ...DONE,
        cursor: { done: DOCUMENT_MAX.rows, total: DOCUMENT_MAX.rows },
      });
      expect(reader.reads).toHaveLength(2);
      const [staged] = await sql<{ same: boolean; n: number; places: number }>(
        ws,
        `select count(*)::int as n, count(places)::int as places,
                bool_and(cells->>0 = '1.' || (row_no - 1) || '.0'
                  and cells->>24 = '1.' || (row_no - 1) || '.24'
                  and places->24->'place'->'cell'->>'row' = (row_no - 1)::text) as same
           from tenant.intake_rows where tenant_id = $1::uuid and project_id = $2::uuid`,
        [projectId],
      );
      const all = DOCUMENT_MAX.rows;
      expect(staged).toEqual({ same: true, n: all, places: all });
      const pages = (await logOf(ws, projectId))
        .filter(({ name }) => name === 'intake.document.page')
        .map(({ detail }) => Number(detail.rows));
      expect(pages.reduce((sum, rows) => sum + rows, 0)).toBe(all);
      expect(Math.max(...pages)).toBeLessThanOrEqual(STAGE_PAGE_ROWS);
      // A page is as long as its bytes let it be, those of the places counted.
      const perRow =
        Buffer.byteLength(JSON.stringify(large.table.rows[9_999])) +
        Buffer.byteLength(
          JSON.stringify(large.places[9_999]?.map((place) => ({ place, from: 'text' }))),
        );
      expect(Math.max(...pages) * perRow).toBeLessThanOrEqual(1.05 * PAGE_BYTES);
    } finally {
      kill.undo();
    }
  }, 120_000);

  it('`resume` is not given back for other bytes: the document is read from its start', async () => {
    const reader = use(
      gives({ tables: [table(1, 3)] }, at(2)),
      gives({ tables: [table(1, 2, { from: 50 })] }),
    );
    const projectId = await project(['a.pdf', '%PDF-a']);
    const runId = await start(projectId);
    await slice(runId);
    const [file] = await sql<{ id: string }>(
      ws,
      `select file_id::text as id from tenant.intake_sources
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    );
    await objectStore()?.write({
      ...{ tenantId: ws.tenantId, fileId: file?.id as string },
      ...{ contentType: 'application/pdf', bytes: bytesOf('%PDF-other') },
    });
    await drive(runId);
    expect(reader.reads.map(({ resume }) => resume)).toEqual([undefined, undefined]);
    expect(
      (await tablesOf(projectId)).map(({ key, rows }) => [key, rows.map(([id]) => id)]),
    ).toEqual([['a.pdf: Table 1', ['1.50.0', '1.51.0']]]);
    expect(await partsOf(projectId)).toHaveLength(1);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['an erasure between two slices', () => inChange(ws, markStagingStale)],
    [
      'a table out of date alone',
      () =>
        sql(
          ws,
          `update tenant.intake_objects set state = 'stale'
            where tenant_id = $1::uuid and state = 'staging' and object_no = 1`,
        ),
    ],
  ])('%s: read from its start', async (_, happens) => {
    const { asked } = pagedReader(THREE_CALLS);
    const projectId = await project(['a.pdf', '%PDF-a']);
    const runId = await start(projectId);
    await slice(runId);
    await slice(runId);
    await happens();
    await drive(runId);
    expect(asked).toEqual([1, 2, 1, 2, 4]);
    expect(await runNow(runId)).toMatchObject(DONE);
    expect((await tablesOf(projectId)).map(({ rows, state }) => [rows.length, state])).toEqual([
      [6, 'ready'],
      [2, 'ready'],
      [1, 'ready'],
    ]);
    expect(await partsOf(projectId)).toHaveLength(3);
  });

  it('what changes while the reader works: the slice writes nothing', async () => {
    const answers = pagedReader(THREE_CALLS);
    const projectId = await project(['a.pdf', '%PDF-a']);
    const runId = await start(projectId);
    await slice(runId);
    setOutsideReader({
      async read() {
        await inChange(ws, markStagingStale);
        return THREE_CALLS[2].gives;
      },
      draw: () => Promise.reject(new Error('nothing is drawn')),
    });
    expect(secondsOf(await slice(runId))).toBe(0);
    expect(await partsOf(projectId)).toEqual([]);
    expect(answers.asked).toEqual([1]);
    const again = pagedReader(THREE_CALLS);
    await drive(runId);
    expect(again.asked).toEqual([1, 2, 4]);
    expect((await tablesOf(projectId)).map(({ rows }) => rows.length)).toEqual([6, 2, 1]);
  });
});

// ---------- a reader that is not to be believed ----------

describe('an answer that ends its document', () => {
  const CODES: Record<DocErrorCode, true> = {
    ...{ too_large: true, unknown_format: true, heic: true, encrypted: true, corrupt: true },
    ...{ empty: true, unpacked_too_large: true, too_many_pages: true, picture_too_large: true },
    time: true,
  };
  it.each(Object.keys(CODES) as DocErrorCode[])('the code %s', async (code) => {
    use({ gives: { ok: false, code, detail: 'Ada Lovelace' } });
    const projectId = await project(['a.pdf', '%PDF-a'], CSV);
    expect(await collect(projectId)).toMatchObject(DONE);
    expect(await sourcesOf(projectId)).toMatchObject([
      { state: 'failed', error: code, file: 'failed' },
      { state: 'staged' },
    ]);
  });

  const first = gives({ tables: [table(1, 2)] }, at(2));
  const second = (over: Partial<ReadDocument>, resume: DocResume | null = null) =>
    gives({ pages: [page(2)], ...over }, resume);
  it.each<[string, { gives: DocResult }[]]>([
    ['page 0', [gives({ pages: [page(0)] })]],
    [
      'a list of 10 million lines',
      [gives({ lines: { length: 10_000_000 } as unknown as DocLine[] })],
    ],
    ['a table that continues none', [gives({ tables: [table(5, 1, { continues: true })] })]],
    ['the same in a later call', [first, second({ tables: [table(2, 1, { continues: true })] })]],
    ['a number given to a second table', [first, second({ tables: [table(1, 1)] })]],
    [
      'a table that goes on with other columns',
      [first, second({ tables: [table(1, 1, { continues: true, columns: ['Name', 'Id'] })] })],
    ],
    ['the same page again and again', [first]],
    ['a page left out', [first, gives({ pages: [page(3)] })]],
    [
      'a line before the last one',
      [gives({ lines: [line(5)] }, at(2)), second({ lines: [line(5, 'again', { page: 2 })] })],
    ],
    [
      'more characters than a document has',
      [
        gives({ lines: [line(1, 'x'.repeat(3_000_000))] }, at(2)),
        second({ lines: [line(2, 'x'.repeat(2_000_001), { page: 2 })] }),
      ],
    ],
    [
      'a cell of a line that is perhaps hidden',
      [
        gives({
          lines: [line(1, 'Ada', { maybeHidden: true })],
          tables: [{ ...table(1, 1), places: [[{ page: 1, line: 1 }, null]] }],
        }),
      ],
    ],
    [
      'a `resume` whose numbers are too long for the table',
      [gives({ tables: [table(1, 1)] }, at(2, { rest: Array(100).fill(1e-300) }))],
    ],
  ])('%s: `corrupt`, and the run goes on', async (_, reads) => {
    const reader = use(...reads);
    const projectId = await project(['a.pdf', '%PDF-a'], CSV);
    expect(await collect(projectId)).toMatchObject(DONE);
    expect(reader.reads.length).toBeLessThanOrEqual(2);
    expect(await sourcesOf(projectId)).toMatchObject([
      { state: 'failed', error: 'corrupt', file: 'failed' },
      { state: 'staged' },
    ]);
    // What was read of it before counts no more.
    expect((await tablesOf(projectId)).filter(({ state }) => state !== 'stale')).toHaveLength(1);
    expect(await partsOf(projectId)).toEqual([]);
  });

  it('the same asked again and another answer: `corrupt`', async () => {
    use(gives({ tables: [table(1, 2)] }), gives({ tables: [table(1, 2, { name: 'Other' })] }));
    const projectId = await project(['a.pdf', '%PDF-a'], CSV);
    expect(await collect(projectId, { sliceMs: 0 })).toMatchObject(DONE);
    expect((await sourcesOf(projectId))[0]).toMatchObject({ state: 'failed', error: 'corrupt' });
  });

  const ROWS = gives({ tables: [table(1, STAGE_PAGE_ROWS + 1), table(2, 1)] });
  it.each<[string, ...{ gives: DocResult }[]]>([
    [
      // Nothing of this one is left to write, and `resume` would be the same for ever.
      'fewer lines',
      gives({ lines: linesOf(PART_LINES + 1) }, at(2)),
      gives({ lines: linesOf(PART_LINES) }, at(2)),
    ],
    [
      'other lines in a part that is written',
      gives({ lines: linesOf(PART_LINES + 1) }, at(2)),
      gives({ lines: linesOf(PART_LINES + 1, 2) }),
    ],
    [
      'fewer rows than are written',
      // Asked for the second time it writes the first page.
      ROWS,
      ROWS,
      gives({ tables: [table(1, STAGE_PAGE_ROWS), table(2, 1)] }),
    ],
  ])(
    'cut and asked for the same again, it gives %s: `corrupt`',
    async (_, ...reads) => {
      const reader = use(...reads);
      const projectId = await project(['a.pdf', '%PDF-a'], CSV);
      const runId = await start(projectId);
      // One commit a slice, up to the other answer.
      while (reader.reads.length < reads.length) await slice(runId, { sliceMs: 0 });
      for (let n = 0; n < 5 && (await runNow(runId)).state === 'running'; n++) await slice(runId);
      expect(await runNow(runId)).toMatchObject(DONE);
      expect((await sourcesOf(projectId))[0]).toMatchObject({ state: 'failed', error: 'corrupt' });
    },
    60_000,
  );

  it.each<[string, (call: number) => Partial<ReadDocument>]>([
    ['lines without a word', (n) => ({ lines: linesOf(340_000, (n - 1) * 340_000 + 1, '') })],
    ['notices', () => ({ notices: Array(340_000).fill({ code: 'page_unread' }) })],
    ['names of columns', (n) => ({ tables: [table(n, 0, { columns: ['x'.repeat(3_400_000)] })] })],
  ])(
    'over all its calls more than a document holds, %s: `corrupt`',
    async (_, part) => {
      const answer = (n: number) =>
        gives({ pages: [page(n)], ...part(n) }, n === 3 ? null : at(n + 1));
      use(answer(1), answer(2), answer(3));
      const projectId = await project(['a.pdf', '%PDF-a'], CSV);
      expect(await collect(projectId)).toMatchObject(DONE);
      expect((await sourcesOf(projectId))[0]).toMatchObject({ state: 'failed', error: 'corrupt' });
      expect(await partsOf(projectId)).toEqual([]);
    },
    60_000,
  );
});

describe('an answer that is taken with care', () => {
  it('its words of explanation and its text stand nowhere but in the parts and the rows', async () => {
    pagedReader(THREE_CALLS);
    const projectId = await project(['Ada.pdf', '%PDF-a']);
    const runId = await start(projectId);
    await drive(runId);
    expect(JSON.stringify(await everythingOf(projectId))).not.toContain('Lovelace');
    const told = JSON.stringify([await logOf(ws, projectId), await runNow(runId)]);
    expect(told).not.toMatch(/Ada|Prices|Table 1|line 2|Same/);
    // Codes and counts, not where.
    expect((await sourcesOf(projectId))[0]?.notices).toEqual([
      { code: 'hidden_text', count: 7 },
      { code: 'page_unread', count: 2 },
    ]);
  });

  it('high numbers are only numbers', async () => {
    use(
      gives({
        lines: [line(10_000_000)],
        notices: [{ code: 'text_cut', count: 10_000_000 }],
      }),
    );
    const projectId = await project(['a.pdf', '%PDF-a']);
    expect(await collect(projectId)).toMatchObject(DONE);
    expect((await sourcesOf(projectId))[0]?.notices).toEqual([
      { code: 'text_cut', count: 10_000_000 },
    ]);
  });

  it('10,000 tables: the first 50 are staged, a notice counts the others', async () => {
    const tables = Array.from({ length: 10_000 }, (_, i) => table(i + 1, 1));
    use(gives({ tables }));
    const projectId = await project(['a.pdf', '%PDF-a']);
    expect(await collect(projectId)).toMatchObject(DONE);
    const staged = await tablesOf(projectId);
    expect(staged.map(({ rows }) => rows[0]?.[0])).toEqual(
      Array.from({ length: DOCUMENT_MAX.tables }, (_, i) => `${i + 1}.0.0`),
    );
    expect((await sourcesOf(projectId))[0]?.notices).toEqual([
      { code: 'tables_over_limit', count: 10_000 - DOCUMENT_MAX.tables },
    ]);
  });

  it('50 columns are taken, 51 are not, nor what goes on of such a table', async () => {
    const names = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);
    use(
      gives(
        { tables: [table(1, 1, { columns: names(51) }), table(2, 1, { columns: names(50) })] },
        at(2),
      ),
      gives({
        pages: [page(2)],
        tables: [
          table(1, 1, { from: 1, columns: names(51), continues: true }),
          table(2, 1, { from: 1, columns: names(50), continues: true }),
        ],
      }),
    );
    const projectId = await project(['a.pdf', '%PDF-a']);
    expect(await collect(projectId)).toMatchObject(DONE);
    expect((await tablesOf(projectId)).map(({ key, rows }) => [key, rows.length])).toEqual([
      ['a.pdf: Table 2', 2],
    ]);
    expect((await sourcesOf(projectId))[0]?.notices).toEqual([
      { code: 'tables_over_limit', count: 1 },
    ]);
  });

  it.each([
    [DOCUMENT_MAX.rows, 'staged', null],
    [DOCUMENT_MAX.rows + 1, 'failed', 'too_many_rows'],
  ])('%i rows over two calls and two tables: %s', async (rows, state, error) => {
    const columns = ['Id'];
    use(
      gives({ tables: [table(1, 10_000, { columns })] }, at(2)),
      gives({
        pages: [page(2)],
        tables: [
          table(1, 9_000, { from: 10_000, columns, continues: true }),
          table(2, rows - 19_000, { columns }),
        ],
      }),
    );
    const projectId = await project(['a.pdf', '%PDF-a'], CSV);
    expect(await collect(projectId)).toMatchObject(DONE);
    expect((await endsOf(projectId))[0]).toEqual(['a.pdf', state, error]);
  });

  it.each([
    ['too_many_rows', { 'intake.rows': 4 }],
    ['too_many_bytes', { 'intake.staged_bytes': 300 }],
  ])('the limits of the project, counted with what it holds: %s', async (code, limits) => {
    use(gives({ tables: [table(1, 4)] }));
    const projectId = await project(CSV, ['a.pdf', '%PDF-a']);
    await override({}, limits);
    expect(await collect(projectId)).toMatchObject(DONE);
    expect(await endsOf(projectId)).toEqual([
      ['good.csv', 'staged', null],
      ['a.pdf', 'failed', code],
    ]);
  });

  it('read once more, its old rows do not count against the limit', async () => {
    const { asked } = pagedReader({ 1: gives({ tables: [table(1, 3), table(2, 3)] }) });
    const projectId = await project(['a.pdf', '%PDF-a']);
    await override({}, { 'intake.rows': 6 });
    await collect(projectId);
    // As a restore leaves it.
    await inChange(ws, markStagingStale);
    await sql(
      ws,
      `update tenant.intake_sources set state = 'uploaded'
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    );
    expect(await collect(projectId)).toMatchObject(DONE);
    expect(asked).toEqual([1, 1]);
    expect((await tablesOf(projectId)).map(({ state, rows }) => [state, rows.length])).toEqual([
      ['ready', 3],
      ['ready', 3],
    ]);
  });

  it('a box of 1e-300 is stored as 0, a NUL as one character', async () => {
    const box = { x0: 1e-300, y0: 0.123_456_789, x1: 0.5, y1: 1 };
    const found = table(1, 1);
    found.table.rows = [['a\0b', null]];
    found.places = [[{ page: 1, box }, null]];
    use(gives({ lines: [line(1, 'text', { box })], tables: [found] }));
    const projectId = await project(['a.pdf', '%PDF-a']);
    expect(await collect(projectId)).toMatchObject(DONE);
    const kept = { x0: 0, y0: 0.123_457, x1: 0.5, y1: 1 };
    expect((await tablesOf(projectId))[0]).toMatchObject({
      rows: [['a\ufffdb', null]],
      places: [[{ place: { page: 1, box: kept }, from: 'text' }, null]],
    });
    expect((await partsOf(projectId))[0]?.lines[0]?.box).toEqual(kept);
  });

  it('names as long as a reader likes are cut, and stay apart', async () => {
    const long = 'n'.repeat(500);
    use(
      gives({
        tables: [
          table(1, 1, { name: long, columns: [`${long}1`, `${long}2`] }),
          table(2, 1, { name: `${long}\ud800` }),
          table(3, 1, { name: '' }),
        ],
      }),
    );
    const projectId = await project(['a.pdf', '%PDF-a']);
    expect(await collect(projectId)).toMatchObject(DONE);
    const tables = await tablesOf(projectId);
    expect(new Set(tables.map(({ key }) => key)).size).toBe(3);
    for (const { key, name, columns, rows } of tables) {
      expect([key, name].every((text) => text.length <= 200 && text.startsWith('a.pdf: '))).toBe(
        true,
      );
      expect(new Set(columns).size).toBe(2);
      expect(rows).toHaveLength(1);
    }
  });
});

describe('the end of a source', () => {
  it('nothing but unread pages: it is read, and the run is done', async () => {
    use(
      gives({
        pages: [page(1, 'picture'), page(2, 'empty')],
        notices: [{ code: 'page_unread', page: 2 }],
      }),
    );
    const projectId = await project(['scan.pdf', '%PDF-a']);
    expect(await collect(projectId)).toMatchObject(DONE);
    expect(await sourcesOf(projectId)).toMatchObject([
      { state: 'staged', error: null, notices: [{ code: 'page_unread' }] },
    ]);
    expect((await partsOf(projectId))[0]?.pages.map(({ kind }) => kind)).toEqual([
      'picture',
      'empty',
    ]);
  });

  it('lines without a word go when all else stands in tables; pages, heads and notices stay', async () => {
    const notices = [{ code: 'merged_cells' as const, count: 1 }];
    const read = (text: string) =>
      gives({ lines: [line(1, ' \t'), line(2, text)], tables: [table(1, 1)], notices });
    use(read(''), read('Call me'));
    const projectId = await project(['tables.pdf', '%PDF-a'], ['letter.pdf', '%PDF-b']);
    expect(await collect(projectId)).toMatchObject(DONE);
    const [tables, letter] = await partsOf(projectId);
    expect(tables).toMatchObject({
      lines: [],
      pages: [{ page: 1 }],
      tables: [{ number: 1 }],
      notices,
    });
    expect(letter?.lines.map(({ text }) => text)).toEqual([' \t', 'Call me']);
  });

  it('a file of tables with the same columns does not take the place of its table', async () => {
    use(gives({ tables: [table(1, 2)] }));
    const projectId = await project(['a.pdf', '%PDF-a'], ['early.csv', 'Id,Name\n1,Ada\n']);
    expect(await collect(projectId)).toMatchObject(DONE);
    await add(projectId, ['late.csv', 'Id,Name\n2,Bo\n']);
    expect(await collect(projectId)).toMatchObject(DONE);
    const tables = await tablesOf(projectId);
    // Nor is it the one table that a file under a new name could be meant for: two are alike.
    expect(tables.map(({ key, rows }) => [key, rows.length])).toEqual([
      ['a.pdf: Table 1', 2],
      ['early', 1],
      ['late', 1],
    ]);
  });
});
