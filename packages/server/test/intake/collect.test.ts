// The collector of files and `intake.tables.get` (TIMPS1S06d; docs/design/part-40-core.md sections
// 3, 4.3 and 5.1; autobuild/SPEC.md Q40.105): what becomes of each kind of file, which files are
// refused and with which code, which table of the project a table of a file replaces, and that a run
// cut or killed anywhere ends with the same rows. The files are those of `@erp/intake-files` or are
// written with its makers; what it expects of them stands in its own cases.
//
// Slices are cut with `sliceMs` and a clock of the test's own; a run is killed by a check that
// refuses the next commit. Nothing here waits. What nobody may read of a file or of a table is in
// `isolation/intake-cases/staging.ts`.
import { commitChange, getTenantDb, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, scratchQueue, withConn } from '@erp/db/testing';
import type * as IntakeFiles from '@erp/intake-files';
import { dispatchOnce, type JobContext, runJob } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { casesOf, type GroupName } from '../../../intake-files/test/cases/index.ts';
import { zipped } from '../../../intake-files/test/make/archive.ts';
import { parts, rows, texts } from '../../../intake-files/test/make/workbook.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { EICAR_TEST_STRING } from '../../src/adapters/scan.ts';
import {
  FILE_MAX,
  PAGE_BYTES,
  PROBLEM_COLUMN,
  READ_BUSY_SECONDS,
  READ_MAX_UNPACKED_BYTES,
  readLimitsOf,
  registerReader,
} from '../../src/intake/collect.ts';
import { beginObject, replacedBy, rowBytes, STAGE_PAGE_ROWS } from '../../src/intake/stage.ts';
import { COLLECT_JOB, markStagingStale, SHOWN_CELL_MAX } from '../../src/intake/store.ts';
import { addSource } from '../../src/intake/uploads.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { type IntakeCollectOptions, runIntakeCollect } from '../../src/jobs/intake-collect.ts';
import { neutralise } from '../../src/procedures/csv-import.ts';
import { bytesOf } from '../files/support.ts';
import type { PrintWorkspace } from '../print/support.ts';
import { exportWorkspace, reportEnv, requestReport } from '../reports/support.ts';
import { book, call, inChange, logOf, type Reply, refusalOf, sql } from './support.ts';

/** What a test changes at the reader of files; the reading itself is always the real one. */
const reader = vi.hoisted(() => ({
  /** Limits a test lowers further, so that a small file passes them. */
  lower: {} as Record<string, number>,
  /** The limits the server gave, by call. */
  asked: [] as unknown[],
  before: undefined as (() => Promise<unknown>) | undefined,
}));
vi.mock('@erp/intake-files', async (importOriginal) => {
  const real = await importOriginal<typeof IntakeFiles>();
  const readSource: typeof real.readSource = async (input) => {
    reader.asked.push(input.limits);
    await reader.before?.();
    return real.readSource({ ...input, limits: { ...input.limits, ...reader.lower } });
  };
  return { ...real, readSource };
});

const ACTOR = { userId: null, staffId: null, requestId: 'collect-test' };
const stubEnv = reportEnv();
let ws: PrintWorkspace;

/** The workspace's own limits of the intake. */
const setLimits = (limits: Record<string, number>) =>
  withConn('migrator', 'platform', (c) =>
    c.query(`update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid`, [
      ws.tenantId,
      JSON.stringify({ 'intake.projects': 1000, ...limits }),
    ]),
  );

beforeAll(async () => {
  stubEnv();
  ws = await exportWorkspace();
  await grantTenantFeature(ws.tenantId, 'intake.core');
  resetJobs();
  registerServerJobs();
}, 240_000);
beforeEach(async () => {
  stubEnv();
  vi.stubEnv('INTAKE_FILE_MAX_CELLS', '');
  vi.stubEnv('INTAKE_FILE_MAX_ROWS', '');
  await setLimits({});
  Object.assign(reader, { lower: {}, asked: [], before: undefined });
});
afterAll(async () => {
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
  vi.unstubAllEnvs();
}, 30_000);

const me = () => ws.members.admin;
const as = (path: string, input: unknown, who = me()) =>
  call(ws, who.session, `intake.${path}`, input);
const ok = (reply: Reply): Reply['data'] => {
  expect(reply.status, JSON.stringify(reply.data)).toBe(200);
  return reply.data;
};

type File = [name: string, content: string | Uint8Array];
async function add(projectId: string, ...files: File[]): Promise<string[]> {
  const ids: string[] = [];
  for (const [name, content] of files) {
    const bytes = typeof content === 'string' ? bytesOf(content) : content;
    ids.push(
      (await addSource(getTenantDb(ws.tenantId), ACTOR, { projectId, name, bytes, limits: {} }))
        .sourceId,
    );
  }
  return ids;
}
async function project(files: File[] = [], who = me()): Promise<string> {
  const { projectId } = ok(await as('projects.create', { name: 'Move' }, who));
  await add(projectId, ...files);
  return projectId;
}
const start = async (projectId: string, who = me()): Promise<string> =>
  ok(await as('collect.start', { projectId }, who)).runId;

/** A context for one run of the handler, outside the queue. */
function contextOf(runId: string): JobContext {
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
  };
}
const slice = (runId: string, options: IntakeCollectOptions = {}) =>
  runIntakeCollect(contextOf(runId), options);

interface RunNow {
  state: string;
  error: string | null;
  cursor: Record<string, unknown>;
}
const runNow = async (runId: string): Promise<RunNow> =>
  (
    await sql<RunNow>(
      ws,
      `select state, error_code as error, cursor from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    )
  )[0] as RunNow;

/** Runs slices until the run has ended; `between` is called after each. Answers how many it took. */
async function drive(
  runId: string,
  options: IntakeCollectOptions = {},
  between?: (n: number) => Promise<unknown>,
): Promise<number> {
  for (let n = 1; ; n++) {
    const result = await slice(runId, options);
    if (!result) return n;
    expect(result, 'a slice that waits for nothing').toEqual({ again: { afterSeconds: 0 } });
    if (n > 200) throw new Error('the collect does not come to an end');
    await between?.(n);
  }
}
/** Collects the project to its end; the run then. */
async function collect(projectId: string, options: IntakeCollectOptions = {}): Promise<RunNow> {
  const runId = await start(projectId);
  await drive(runId, options);
  return runNow(runId);
}
/** Collects `files` in a new project. */
async function collected(files: File[], options: IntakeCollectOptions = {}) {
  const projectId = await project(files);
  const run = await collect(projectId, options);
  return { projectId, run };
}
const DONE = { state: 'done', error: null };

interface SourceNow {
  name: string;
  state: string;
  error: string | null;
  notices: Record<string, unknown>[];
}
const sourcesOf = (projectId: string) =>
  sql<SourceNow>(
    ws,
    `select name, state, error_code as error, notices from tenant.intake_sources
      where tenant_id = $1::uuid and project_id = $2::uuid order by created_at, id`,
    [projectId],
  );
/** The state of each source, with its code when it has one. */
const endsOf = async (projectId: string) =>
  (await sourcesOf(projectId)).map(({ name, state, error }) => [name, error ?? state]);

interface TableNow {
  key: string;
  name: string;
  state: string;
  columns: string[];
  rows: (string | null)[][];
}
/** The tables of the project with their rows in order; `rows` and `bytes` are compared with them. */
async function tablesOf(projectId: string): Promise<TableNow[]> {
  const found = await sql<TableNow & { n: number; bytes: number }>(
    ws,
    `select o.object_key as key, o.name, o.state, o.columns, o.rows as n, o.bytes::float8 as bytes,
            coalesce((select jsonb_agg(r.cells order by r.row_no) from tenant.intake_rows r
              where r.tenant_id = o.tenant_id and r.project_id = o.project_id
                and r.object_no = o.object_no), '[]') as rows
       from tenant.intake_objects o where o.tenant_id = $1::uuid and o.project_id = $2::uuid
      order by o.object_no`,
    [projectId],
  );
  return found.map(({ n, bytes, ...table }) => {
    expect(n, `rows of ${table.key}`).toBe(table.rows.length);
    const measured = table.rows.reduce((sum, row) => sum + rowBytes(row), 0);
    expect(bytes, `bytes of ${table.key}`).toBe(measured);
    return table;
  });
}
/** For each table its key and its rows. */
const rowsByKey = async (projectId: string) =>
  Object.fromEntries((await tablesOf(projectId)).map(({ key, rows: cells }) => [key, cells]));
/** The pages the project was written in: how many rows of tables were committed at a time. */
const pagesOf = async (projectId: string) =>
  (await logOf(ws, projectId)).filter((entry) => entry.name === 'intake.table.page').length;

/** A case of `@erp/intake-files` with the answer that package expects. */
function fixture(group: GroupName, id: string) {
  const found = [...casesOf(group, 'fixed'), ...casesOf(group, 'hostile')].find((c) => c.id === id);
  if (!found || !('bytes' in found)) throw new Error(`no case ${group}/${id}`);
  return found;
}
const csv = (n: number, from = 1): string =>
  `Id,Name\n${Array.from({ length: n }, (_, i) => `${from + i},Person ${from + i}\n`).join('')}`;

describe('what a file becomes', () => {
  it.each([
    ['csv', 'semicolon', 'items.csv'],
    ['csv', 'tab', 'export.tsv'],
    ['csv', 'windows-1252', 'names.txt'],
    ['xlsx', 'three-sheets', 'book.xlsx'],
    ['vcard', 'several-cards', 'book.vcf'],
    ['json', 'object-of-arrays', 'export.json'],
    ['zip', 'mixed-kinds', 'export.zip'],
  ] as const)('%s, %s: its tables, each row in its place', async (group, id, name) => {
    const { bytes, expect: expected } = fixture(group, id);
    if (!('bundle' in expected)) throw new Error('a case that is refused');
    const { projectId, run } = await collected([[name, bytes()]]);
    expect(run).toMatchObject(DONE);
    expect(await endsOf(projectId)).toEqual([[name, 'staged']]);
    const isOne = group === 'csv';
    expect(
      (await tablesOf(projectId)).map(({ name: table, state, columns, rows: cells }) => ({
        ...(isOne ? {} : { name: table }),
        state,
        columns,
        rows: cells,
      })),
    ).toEqual(
      expected.bundle.tables.map(({ name: table, columns, rows: cells }) => ({
        ...(isOne ? {} : { name: table }),
        state: 'ready',
        columns,
        rows: cells,
      })),
    );
    const total = expected.bundle.tables.reduce((sum, table) => sum + table.rows.length, 0);
    expect(run.cursor).toEqual({ done: total, total });
  });

  it('a file of skipped rows: its extra column goes, and the quotes of the export', async () => {
    const own = [
      ['=1+1', '+46 70'],
      ["'quoted'", '-'],
    ];
    const head = ['Name', '+Phone'].map(neutralise).join(',');
    const lines = own.map((row) => `${row.map(neutralise).join(',')},required`);
    const { projectId } = await collected([
      ['skipped.csv', `${[`${head},${PROBLEM_COLUMN}`, ...lines].join('\n')}\n`],
      // Without that column a quote is the customer's own.
      ['plain.csv', "Id,Note\n1,'=x\n"],
    ]);
    expect(await tablesOf(projectId)).toMatchObject([
      { columns: ['Name', '+Phone'], rows: own },
      { columns: ['Id', 'Note'], rows: [['1', "'=x"]] },
    ]);
  });

  it('a NUL and half a character leave a cell, and a notice counts the cells', async () => {
    const people = [
      { a: 'x\0y', b: 'z' },
      { a: '\0', b: 'half \ud83d' },
    ];
    const { projectId, run } = await collected([['people.json', JSON.stringify(people)]], {
      sliceMs: 0,
    });
    expect(run).toMatchObject(DONE);
    expect(await rowsByKey(projectId)).toEqual({
      people: [
        ['xy', 'z'],
        ['', 'half \ufffd'],
      ],
    });
    const [source] = await sourcesOf(projectId);
    expect(source?.notices).toEqual([{ code: 'characters_removed', count: 3 }]);
  });

  it('rows of very long cells go in pages by their bytes', async () => {
    const long = 'x'.repeat(100_000);
    const n = Math.ceil((2.5 * PAGE_BYTES) / long.length);
    const { projectId, run } = await collected([
      ['long.csv', `Id,Text\n${Array.from({ length: n }, (_, i) => `${i},${long}\n`).join('')}`],
    ]);
    expect(run).toMatchObject(DONE);
    expect(await pagesOf(projectId)).toBe(3);
    const [table] = await tablesOf(projectId);
    expect(table?.rows.map(([id, text]) => [id, text?.length])).toEqual(
      Array.from({ length: n }, (_, i) => [String(i), long.length]),
    );
  });

  it('the size of a row is what the database counts, whatever characters it holds', async () => {
    const odd = Array.from({ length: 0x20 }, (_, i) => String.fromCharCode(i)).join('');
    const cells = [odd, '"\\/', '\u007f\u0080\u2028\u2029', 'é漢😀', '', null];
    const table = [Object.fromEntries(cells.map((cell, i) => [`c${i}`, cell]))];
    const { projectId } = await collected([['odd.json', JSON.stringify(table)]]);
    // `tablesOf` compares `bytes` with `rowBytes`; here with the database's own measure too.
    const [row] = await sql<{ same: boolean }>(
      ws,
      `select o.bytes = (select sum(octet_length(r.cells::text)) from tenant.intake_rows r
                          where r.project_id = o.project_id) as same
         from tenant.intake_objects o where o.tenant_id = $1::uuid and o.project_id = $2::uuid`,
      [projectId],
    );
    expect(row).toEqual({ same: true });
    expect((await tablesOf(projectId))[0]?.rows).toHaveLength(1);
  });
});

describe('notices', () => {
  it('name tables and codes, never what stands in the file', async () => {
    const secret = 'Jane Doe';
    const { projectId } = await collected([
      ['keys.json', JSON.stringify({ [secret]: 1, [`${secret} 2`]: 2, people: [{ id: '1' }] })],
      [
        'export.zip',
        zipped([
          ['a.csv', csv(1)],
          ['b.json', JSON.stringify({ [secret]: 1, x: [{ id: 1 }] })],
          ['c.bin', new Uint8Array([0, 1, 2, 3])],
        ]),
      ],
      ['cut.csv', `Id,Id\n1,${'x'.repeat(100_001)}\n`],
    ]);
    const sources = await sourcesOf(projectId);
    expect(sources.map(({ notices }) => notices)).toEqual([
      [{ code: 'entry_skipped', count: 2 }],
      expect.arrayContaining([{ code: 'entry_skipped', count: 2 }]),
      expect.arrayContaining([
        { table: 'cut', code: 'header_renamed', count: 1 },
        { table: 'cut', code: 'cell_cut', count: 1 },
      ]),
    ]);
    expect(JSON.stringify(sources)).not.toContain('Jane');
    // The person reads them as they are.
    const { sources: shown } = ok(await as('projects.get', { projectId }));
    expect(shown.map((s: SourceNow) => s.notices)).toEqual(sources.map((s) => s.notices));
  });

  it('are at most 100, and say how many more there were', async () => {
    // 101 notices: two of the table (its encoding, its header), one of the book without a row, and one
    // of each of its sheets, which are dropped and so cost no commit.
    const empty = Array.from({ length: 98 }, (_, i): [string] => [`t${i}`]);
    const { projectId } = await collected([
      [
        'many.zip',
        zipped([
          ['a.csv', 'A,A\n1,2\n'],
          ['book.xlsx', book(...empty)],
        ]),
      ],
    ]);
    const [source] = await sourcesOf(projectId);
    expect(source).toMatchObject({ state: 'staged', error: null });
    expect(source?.notices).toHaveLength(100);
    expect(source?.notices.at(-1)).toEqual({ code: 'more_notices', count: 2 });
  });
});

describe('a file that is not read', () => {
  /** Files with what is left of the limits when they are read, each refused by the reader itself. */
  const refused: [
    code: string,
    name: string,
    content: () => string | Uint8Array,
    lower?: Record<string, number>,
  ][] = [
    ['too_large', 'a.csv', () => csv(3), { maxBytes: 10 }],
    ['unknown_format', 'a.csv', () => '%PDF-1.7\n%âãÏÓ\n'],
    ['encrypted', 'a.xlsx', () => fixture('kind', 'encrypted').bytes()],
    ['corrupt', 'a.zip', () => zipped([['a.csv', csv(50)]]).slice(0, 80)],
    ['empty', 'a.csv', () => '\n\n\n'],
    [
      'too_many_entries',
      'a.zip',
      () =>
        zipped([
          ['a.csv', csv(1)],
          ['b.csv', csv(1)],
        ]),
      { maxEntries: 1 },
    ],
    ['unpacked_too_large', 'a.zip', () => zipped([['a.csv', csv(99)]]), { maxUnpackedBytes: 99 }],
    [
      'too_many_tables',
      'a.xlsx',
      () => book(['A', ['x'], ['1']], ['B', ['x'], ['1']]),
      { maxTables: 1 },
    ],
    ['too_many_rows', 'a.csv', () => csv(3), { maxRows: 2 }],
    ['too_many_columns', 'a.csv', () => csv(3), { maxColumns: 1 }],
    ['too_many_cells', 'a.csv', () => csv(3), { maxCells: 5 }],
  ];
  it.each(refused)('%s reaches the person as it comes', async (code, name, content, lower = {}) => {
    reader.lower = lower;
    const { projectId, run } = await collected([[name, content()]]);
    expect(run).toMatchObject({ state: 'failed', error: 'no_source_read' });
    expect(ok(await as('projects.get', { projectId }))).toMatchObject({
      sources: [{ state: 'failed', errorCode: code, notices: [] }],
      objects: [],
    });
  });

  it("the reader's own fixed limits too: 200,001 different keys of a JSON text", async () => {
    const keys = Array.from({ length: 200_001 }, (_, i) => `"k${i}":1`);
    const { projectId } = await collected([['keys.json', `[{${keys.join(',')}}]`]]);
    expect(await endsOf(projectId)).toEqual([['keys.json', 'too_many_cells']]);
  });

  it('a row that no commit could write is refused before the first one', async () => {
    // 495 cells of one shared text of 100,000 characters: a small file, a row of 148 MB.
    const text = '漢'.repeat(100_000);
    const cells = Array.from({ length: 495 }, (_, i) => i);
    const shared = zipped(
      parts({
        sheets: [
          {
            name: 'S',
            rows:
              rows(texts(...cells.map((i) => `c${i}`))) +
              `<row r="2">${cells.map(() => '<c t="s"><v>0</v></c>').join('')}</row>`,
          },
        ],
        shared: [`<t>${text}</t>`],
      }),
    );
    const { projectId } = await collected([['wide.xlsx', shared]]);
    expect(await endsOf(projectId)).toEqual([['wide.xlsx', 'row_too_large']]);
    expect(await tablesOf(projectId)).toEqual([]);
  });

  it('does not stop the others: infected, gone, unreadable, without a reader', async () => {
    const files: File[] = [
      ['one.csv', csv(1)],
      ['infected.csv', `Id\n${EICAR_TEST_STRING}\n`],
      ['gone.csv', csv(2)],
      ['old.csv', '%PDF-1.7\n'],
      ['two.csv', csv(2, 10)],
    ];
    const projectId = await project(files);
    const [gone] = await sql<{ id: string }>(
      ws,
      `select file_id::text as id from tenant.intake_sources
        where tenant_id = $1::uuid and project_id = $2::uuid and name = 'gone.csv'`,
      [projectId],
    );
    await objectStore()?.remove({ tenantId: ws.tenantId, fileId: gone?.id as string });
    expect(await collect(projectId)).toMatchObject(DONE);
    expect(await endsOf(projectId)).toEqual([
      ['one.csv', 'staged'],
      ['infected.csv', 'infected'],
      ['gone.csv', 'file_gone'],
      ['old.csv', 'unknown_format'],
      ['two.csv', 'staged'],
    ]);
    expect(Object.keys(await rowsByKey(projectId))).toEqual(['one', 'two']);
  });

  it('a kind of file nobody reads: `reader_missing`', async () => {
    // The extension says who reads a file; that reader is taken out here.
    const back = registerReader('tables', undefined as never);
    try {
      const { projectId, run } = await collected([['a.csv', csv(1)]]);
      expect(run).toMatchObject({ state: 'failed', error: 'no_source_read' });
      expect(await endsOf(projectId)).toEqual([['a.csv', 'reader_missing']]);
    } finally {
      back();
    }
  });

  it('a file its reader puts off stays, the others are read, and the next collect reads it', async () => {
    const back = registerReader('documents', async () => ({ state: 'later', code: 'not_now' }));
    try {
      const { projectId } = ok(await as('projects.create', { name: 'Move' }));
      const db = getTenantDb(ws.tenantId);
      const letter = { projectId, name: 'letter.pdf', bytes: bytesOf('%PDF-'), limits: {} };
      await addSource(db, ACTOR, { ...letter, documents: true });
      expect(await collect(projectId)).toMatchObject({ state: 'failed', error: 'not_now' });
      await add(projectId, ['a.csv', csv(1)]);
      expect(await collect(projectId)).toMatchObject(DONE);
      const [put, read] = await sourcesOf(projectId);
      expect([put, read]).toMatchObject([
        { state: 'uploaded', error: 'not_now' },
        { state: 'staged', error: null },
      ]);
      registerReader('documents', async () => ({ state: 'failed', code: 'corrupt' }));
      const runId = await start(projectId);
      expect((await sourcesOf(projectId))[0]).toMatchObject({ state: 'uploaded', error: null });
      await drive(runId);
      expect((await sourcesOf(projectId))[0]).toMatchObject({ state: 'failed', error: 'corrupt' });
    } finally {
      back();
    }
  });

  it('its bytes gone between two slices: what was read of it counts no more', async () => {
    const projectId = await project([
      ['book.xlsx', book(['A', ['x'], ['1']], ['B', ['x', 'y'], ['1', '2']])],
      ['after.csv', csv(1)],
    ]);
    const runId = await start(projectId);
    await drive(runId, { sliceMs: 0 }, async (n) => {
      if (n !== 3) return;
      expect((await tablesOf(projectId)).map((t) => t.state)).toEqual(['ready', 'staging']);
      const [file] = await sql<{ id: string }>(
        ws,
        `select file_id::text as id from tenant.intake_sources
          where tenant_id = $1::uuid and project_id = $2::uuid and name = 'book.xlsx'`,
        [projectId],
      );
      await objectStore()?.remove({ tenantId: ws.tenantId, fileId: file?.id as string });
    });
    expect(await runNow(runId)).toMatchObject(DONE);
    expect(await endsOf(projectId)).toEqual([
      ['book.xlsx', 'file_gone'],
      ['after.csv', 'staged'],
    ]);
    expect((await tablesOf(projectId)).map(({ key, state }) => [key, state])).toEqual([
      ['A', 'stale'],
      ['B', 'stale'],
      ['after', 'ready'],
    ]);
  });
});

describe('the limits', () => {
  it('the reader gets the lowest of its own, the server and the project, whole numbers all', async () => {
    const server = {
      maxBytes: 26_214_400,
      maxRows: FILE_MAX.rows,
      maxUnpackedBytes: READ_MAX_UNPACKED_BYTES,
      maxCells: FILE_MAX.cells,
    };
    await collected([['a.csv', csv(1)]]);
    await setLimits({ 'intake.rows': 7, 'intake.staged_bytes': 1000 });
    await collected([['a.csv', csv(1)]]);
    expect(reader.asked).toEqual([server, { ...server, maxRows: 7, maxUnpackedBytes: 1000 }]);
    // A higher limit of the project raises none of the server's; no limit is left to a default.
    const higher = { 'intake.staged_bytes': 1e12, 'intake.file_bytes': 1, 'intake.rows': 1e9 };
    expect(readLimitsOf(higher)).toEqual(server);
    for (const wrong of [Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY]) {
      expect(readLimitsOf({ 'intake.rows': wrong, 'intake.staged_bytes': wrong })).toEqual(server);
    }
  });

  /** What a lowered variable of the worker makes of `content`: its end, and what was staged. */
  async function withVariable(name: string, value: string, file: File) {
    vi.stubEnv(name, value);
    const { projectId } = await collected([file]);
    const staged = Object.values(await rowsByKey(projectId)).reduce((sum, t) => sum + t.length, 0);
    return [(await endsOf(projectId))[0]?.[1], staged];
  }

  it('cells of one file, lowered by the worker: at the limit, and one over it', async () => {
    // Three rows of two cells: the one a short row lacks counts, the header does not.
    const file: File = ['a.csv', 'Id,Name\n1,Ann\n2,Bo\n3\n'];
    expect(await withVariable('INTAKE_FILE_MAX_CELLS', '6', file)).toEqual(['staged', 3]);
    expect(await withVariable('INTAKE_FILE_MAX_CELLS', '5', file)).toEqual(['too_many_cells', 0]);
  });

  it('rows of one file, lowered by the worker: at the limit, and one over it', async () => {
    const one: File = ['a.csv', csv(3)];
    // The reader counts each table by itself, the limit is of the file.
    const two: File = [
      'a.zip',
      zipped([
        ['a.csv', csv(2)],
        ['b.csv', 'X\n1\n'],
      ]),
    ];
    for (const file of [one, two]) {
      expect(await withVariable('INTAKE_FILE_MAX_ROWS', '3', file)).toEqual(['staged', 3]);
      expect(await withVariable('INTAKE_FILE_MAX_ROWS', '2', file)).toEqual(['too_many_rows', 0]);
    }
    // The limit of the project holds beside it, whichever is less.
    await setLimits({ 'intake.rows': 2 });
    expect(await withVariable('INTAKE_FILE_MAX_ROWS', '3', two)).toEqual(['too_many_rows', 0]);
    await setLimits({ 'intake.rows': 1e6 });
    expect(await withVariable('INTAKE_FILE_MAX_ROWS', '2', two)).toEqual(['too_many_rows', 0]);
  });

  it('no value, a senseless one and one above the default give the default', () => {
    const most = { maxCells: 1_500_000, maxRows: 250_000 };
    for (const value of [undefined, '', '  ', '0', '-5', '1.5', '1e3', 'many', '9'.repeat(30)]) {
      vi.stubEnv('INTAKE_FILE_MAX_CELLS', value);
      vi.stubEnv('INTAKE_FILE_MAX_ROWS', value);
      expect(readLimitsOf({}), String(value)).toMatchObject(most);
    }
    vi.stubEnv('INTAKE_FILE_MAX_CELLS', '1500001');
    vi.stubEnv('INTAKE_FILE_MAX_ROWS', '250001');
    expect(readLimitsOf({ 'intake.rows': 1e9 })).toMatchObject(most);
    vi.stubEnv('INTAKE_FILE_MAX_CELLS', ' 1499999 ');
    vi.stubEnv('INTAKE_FILE_MAX_ROWS', '249999');
    expect(readLimitsOf({})).toMatchObject({ maxCells: 1_499_999, maxRows: 249_999 });
  });

  it('a limit of 0 refuses: the run ends at once, with nothing staged', async () => {
    for (const [key, code] of [
      ['intake.rows', 'too_many_rows'],
      ['intake.staged_bytes', 'too_many_bytes'],
    ] as const) {
      await setLimits({ [key]: 0 });
      const projectId = await project([['a.csv', csv(1)]]);
      expect(await collect(projectId), key).toMatchObject({
        state: 'failed',
        error: 'no_source_read',
      });
      expect(await endsOf(projectId), key).toEqual([['a.csv', code]]);
      expect(await rowsByKey(projectId), key).toEqual({});
    }
  });

  it('rows: all tables of a file with what stays, counted before the first is written', async () => {
    await setLimits({ 'intake.rows': 10 });
    const projectId = await project([['people.csv', csv(6)]]);
    expect(await collect(projectId)).toMatchObject(DONE);
    // 5 new rows beside the 6, in a table that would fit by itself.
    await add(projectId, [
      'more.zip',
      zipped([
        ['a.csv', 'X\n1\n'],
        ['b.csv', 'Y\n1\n2\n3\n4\n'],
      ]),
    ]);
    expect(await collect(projectId)).toMatchObject({ state: 'failed', error: 'no_source_read' });
    expect((await endsOf(projectId))[1]).toEqual(['more.zip', 'too_many_rows']);
    expect(Object.keys(await rowsByKey(projectId)), 'nothing of it').toEqual(['people']);
    // At the limit: the 6 rows are replaced, though the new table before them comes first.
    await add(projectId, [
      'whole.zip',
      zipped([
        ['a.csv', 'X\n1\n2\n3\n4\n5\n'],
        ['people.csv', csv(5)],
      ]),
    ]);
    expect(await collect(projectId, { sliceMs: 0 })).toMatchObject(DONE);
    const held = await rowsByKey(projectId);
    expect([held.a?.length, held.people?.length]).toEqual([5, 5]);
  });

  it('bytes: at the limit, and one over it', async () => {
    const cells = [
      ['1', 'é"\n'],
      ['2', 'x'],
    ];
    const content = JSON.stringify(cells.map(([id, text]) => ({ id, text })));
    const bytes = cells.reduce((sum, row) => sum + rowBytes(row), 0);
    // The size the file itself unpacks to is below both.
    await setLimits({ 'intake.staged_bytes': bytes });
    const fits = await collected([['a.json', content]]);
    expect(fits.run).toMatchObject(DONE);
    await setLimits({ 'intake.staged_bytes': bytes - 1 });
    const { projectId } = await collected([['a.json', content]]);
    expect(await endsOf(projectId)).toEqual([['a.json', 'too_many_bytes']]);
    expect(await tablesOf(projectId)).toEqual([]);
  });

  it('lowered while a file is read: the file fails, and what was read of it counts no more', async () => {
    const projectId = await project([
      [
        'two.zip',
        zipped([
          ['a.csv', 'X\n1\n2\n'],
          ['b.csv', 'Y\n1\n2\n'],
        ]),
      ],
    ]);
    const runId = await start(projectId);
    await drive(runId, { sliceMs: 0 }, async (n) => {
      if (n === 2) await setLimits({ 'intake.rows': 3 });
    });
    expect(await endsOf(projectId)).toEqual([['two.zip', 'too_many_rows']]);
    expect((await tablesOf(projectId)).map(({ state }) => state)).toEqual(['stale', 'stale']);
  });
});

describe('which table of the project it is', () => {
  it('the same file again replaces its rows, under its own name and under a new one', async () => {
    const projectId = await project([['november.csv', csv(3)]]);
    await collect(projectId);
    await add(projectId, ['november.csv', csv(2, 10)]);
    await collect(projectId);
    expect(await rowsByKey(projectId)).toEqual({
      november: [
        ['10', 'Person 10'],
        ['11', 'Person 11'],
      ],
    });
    await add(projectId, ['december.csv', csv(1, 20)]);
    await collect(projectId);
    expect(await tablesOf(projectId)).toMatchObject([
      { key: 'november', name: 'december', rows: [['20', 'Person 20']] },
    ]);
    expect(await saidOf(projectId)).toEqual([
      { table: 'november', by: 'signature', rowsBefore: 2, rowsAfter: 1 },
    ]);
    // Its columns are all that finds it: with one more it is a table of its own.
    await add(projectId, ['december.csv', 'Id,Name,City\n1,Ada,Paris\n']);
    await collect(projectId);
    expect(Object.keys(await rowsByKey(projectId))).toEqual(['november', 'december']);
  });

  const months = (...names: string[]): Uint8Array =>
    zipped(names.map((name, i) => [`${name}.csv`, csv(1, 100 * (i + 1))]));
  const person = (id: number) => [[String(id), `Person ${id}`]];

  it.each([
    ['in one slice', undefined],
    ['with a cut after every commit', 0],
  ])('two tables of the same columns in one collect stay two, %s', async (_, sliceMs) => {
    const options = sliceMs === undefined ? {} : { sliceMs };
    const projectId = await project([['old.csv', csv(1)]]);
    await collect(projectId);
    // The first takes the one table with these columns, the second may not.
    await add(projectId, ['new.zip', months('january', 'february')]);
    expect(await collect(projectId, options)).toMatchObject(DONE);
    expect(await rowsByKey(projectId)).toEqual({ old: person(100), february: person(200) });
    // Two files, and in the second the same sheet name.
    await add(
      projectId,
      ['a.xlsx', book(['Sheet1', ['A'], ['a']])],
      ['b.xlsx', book(['Sheet1', ['A'], ['b']])],
    );
    expect(await collect(projectId, options)).toMatchObject(DONE);
    const twice = { ...(await rowsByKey(projectId)) };
    expect([twice.Sheet1, twice.Sheet1_2]).toEqual([[['a']], [['b']]]);
    // The same two files again find the same two tables.
    await add(
      projectId,
      ['a.xlsx', book(['Sheet1', ['A'], ['a2']])],
      ['b.xlsx', book(['Sheet1', ['A'], ['b2']])],
    );
    await collect(projectId, options);
    const again = await rowsByKey(projectId);
    expect([again.Sheet1, again.Sheet1_2]).toEqual([[['a2']], [['b2']]]);
    expect(Object.keys(again)).toHaveLength(4);
  });

  it('a table leaves the key of a later table of its file alone', async () => {
    const projectId = await project([['november.csv', csv(1)]]);
    await collect(projectId);
    await add(projectId, ['year.zip', months('december', 'november')]);
    await collect(projectId, { sliceMs: 0 });
    expect(await rowsByKey(projectId)).toEqual({ november: person(200), december: person(100) });
  });
});

/** What the newest run of the project says it replaced. */
async function saidOf(projectId: string) {
  const { runs } = ok(await as('projects.get', { projectId }));
  const [{ id, replaced }] = runs;
  expect(ok(await as('runs.get', { projectId, runId: id })).replaced).toEqual(replaced);
  expect(replaced.count).toBe(replaced.tables.length);
  return replaced.tables;
}

describe('two tables of one name', () => {
  const CONTACTS = ['Id', 'Name', 'Phone', 'Mail'];
  const COMPANIES = ['Id', 'Company', 'City', 'Tax no'];
  /** `n` rows as wide as `columns`, told apart by `what`. */
  const cells = (what: string, columns: string[], n: number): string[][] =>
    Array.from({ length: n }, (_, i) => columns.map((_, c) => `${what} ${i} ${c}`));

  /**
   * Collects `file`, a workbook with one sheet, and answers what the run says it replaced. The limit
   * of rows is what the project holds in the end by `replacedBy`: had the collect replaced less than
   * that says, it would be over the limit, had it replaced more, fewer rows would be there.
   */
  async function collectBook(
    projectId: string,
    file: string,
    columns: string[],
    given: string[][],
    sheet = 'Sheet1',
  ) {
    const [sourceId] = await add(projectId, [file, book([sheet, columns, ...given])]);
    const { held, replaced } = await getTenantDb(ws.tenantId).read((tx) =>
      replacedBy(tx, projectId, [{ name: sheet, columns }], [], sourceId),
    );
    const rowsLeft = held.rows - (replaced[0]?.rows ?? 0) + given.length;
    await setLimits({ 'intake.rows': rowsLeft });
    expect(await collect(projectId)).toMatchObject(DONE);
    await setLimits({});
    const all = Object.values(await rowsByKey(projectId));
    expect(all.reduce((sum, table) => sum + table.length, 0)).toBe(rowsLeft);
    return saidOf(projectId);
  }

  it('of two files: both kept whole, told apart, and each found again', async () => {
    const projectId = await project();
    const contacts = cells('contact', CONTACTS, 3);
    const companies = cells('company', COMPANIES, 2);
    expect(await collectBook(projectId, 'contacts.xlsx', CONTACTS, contacts)).toEqual([]);
    expect(await collectBook(projectId, 'companies.xlsx', COMPANIES, companies)).toEqual([]);
    expect(await rowsByKey(projectId)).toEqual({ Sheet1: contacts, Sheet1_2: companies });
    expect(ok(await as('projects.get', { projectId })).objects).toMatchObject([
      { key: 'Sheet1', name: 'Sheet1', columns: CONTACTS, rows: 3, state: 'ready' },
      { key: 'Sheet1_2', name: 'Sheet1_2', columns: COMPANIES, rows: 2, state: 'ready' },
    ]);
    // Read again, and once more with a column more: its own table each time.
    const fewer = cells('new', COMPANIES, 1);
    expect(await collectBook(projectId, 'companies.xlsx', COMPANIES, fewer)).toEqual([
      { table: 'Sheet1_2', by: 'signature', rowsBefore: 2, rowsAfter: 1 },
    ]);
    const more = [...COMPANIES, 'Web'];
    const wider = cells('wide', more, 4);
    expect(await collectBook(projectId, 'companies.xlsx', more, wider)).toEqual([
      { table: 'Sheet1_2', by: 'file_name', rowsBefore: 1, rowsAfter: 4 },
    ]);
    expect(await rowsByKey(projectId)).toEqual({ Sheet1: contacts, Sheet1_2: wider });
    expect((await tablesOf(projectId)).map(({ name }) => name)).toEqual(['Sheet1', 'Sheet1_2']);
    // Found by its columns, whatever the file is called; the same file again is said too.
    for (const file of ['people.xlsx', 'people.xlsx']) {
      expect(await collectBook(projectId, file, CONTACTS, contacts)).toEqual([
        { table: 'Sheet1', by: 'signature', rowsBefore: 3, rowsAfter: 3 },
      ]);
    }
  });

  it('a corrected file with one more column replaces the first one, and it is said', async () => {
    const projectId = await project();
    await collectBook(projectId, 'contacts.xlsx', CONTACTS, cells('old', CONTACTS, 3));
    const columns = ['Title', ...CONTACTS];
    const corrected = cells('new', columns, 2);
    expect(await collectBook(projectId, 'contacts.xlsx', columns, corrected)).toEqual([
      { table: 'Sheet1', by: 'file_name', rowsBefore: 3, rowsAfter: 2 },
    ]);
    expect(await rowsByKey(projectId)).toEqual({ Sheet1: corrected });
  });

  it('two different files of one name are both kept', async () => {
    const projectId = await project();
    const [first, second] = [cells('one', CONTACTS, 2), cells('two', COMPANIES, 2)];
    await collectBook(projectId, 'export.xlsx', CONTACTS, first);
    expect(await collectBook(projectId, 'export.xlsx', COMPANIES, second)).toEqual([]);
    expect(await rowsByKey(projectId)).toEqual({ Sheet1: first, Sheet1_2: second });
  });

  it('exactly half of the columns is enough in a file of the same name, one fewer is not', async () => {
    const half = ['E-MAIL', 'x', 'y', 'z', 'phone'];
    const files: [file: string, columns: string[], key: string][] = [
      ['export.xlsx', half, 'Sheet1'],
      ['Export.xlsx', half, 'Sheet1_2'],
      ['export.xlsx', half.slice(0, -1), 'Sheet1_2'],
    ];
    for (const [file, columns, key] of files) {
      const projectId = await project();
      await collectBook(projectId, 'export.xlsx', ['Id', 'Name', 'Phone', 'e mail'], [['1']]);
      expect(await collectBook(projectId, file, columns, [['2']])).toEqual(
        key === 'Sheet1' ? [{ table: key, by: 'file_name', rowsBefore: 1, rowsAfter: 1 }] : [],
      );
      expect((await rowsByKey(projectId))[key]?.[0]?.[0]).toBe('2');
    }
    // Signs alone are all one name to the signature: it counts as often as both have it.
    const projectId = await project();
    await collectBook(projectId, 'signs.xlsx', ['#', '%', '$', 'Id'], [['1']]);
    expect(await collectBook(projectId, 'signs.xlsx', ['#', 'a', 'b'], [['2']])).toEqual([]);
  });

  it('a `Sheet1_2` that is already there is left alone', async () => {
    const projectId = await project();
    await collectBook(projectId, 'other.xlsx', ['Other'], [['o']], 'Sheet1_2');
    await collectBook(projectId, 'contacts.xlsx', CONTACTS, cells('contact', CONTACTS, 1));
    const companies = cells('company', COMPANIES, 2);
    expect(await collectBook(projectId, 'companies.xlsx', COMPANIES, companies)).toEqual([]);
    expect(await collectBook(projectId, 'companies.xlsx', COMPANIES, companies)).toMatchObject([
      { table: 'Sheet1_3', rowsBefore: 2 },
    ]);
    const all = await rowsByKey(projectId);
    expect(Object.keys(all)).toEqual(['Sheet1_2', 'Sheet1', 'Sheet1_3']);
    expect([all.Sheet1_2, all.Sheet1_3]).toEqual([[['o']], companies]);
  });

  it('a table of a removed file has no file name, but still its columns', async () => {
    const removed = async () => {
      const projectId = await project();
      await collectBook(projectId, 'contacts.xlsx', CONTACTS, cells('old', CONTACTS, 3));
      const { sources } = ok(await as('projects.get', { projectId }));
      ok(await as('files.remove', { projectId, sourceId: sources[0].id }));
      return projectId;
    };
    const wider = [...CONTACTS, 'Web'];
    const one = await removed();
    expect(await collectBook(one, 'contacts.xlsx', wider, cells('new', wider, 1))).toEqual([]);
    expect((await tablesOf(one)).map(({ key, state }) => [key, state])).toEqual([
      ['Sheet1', 'stale'],
      ['Sheet1_2', 'ready'],
    ]);
    // Its rows counted no more, so none are lost.
    const two = await removed();
    expect(await collectBook(two, 'contacts.xlsx', CONTACTS, cells('new', CONTACTS, 1))).toEqual([
      { table: 'Sheet1', by: 'signature', rowsBefore: 0, rowsAfter: 1 },
    ]);
  });

  it.each(['cancelled', 'failed'])(
    'after a run that was %s, the next one keeps both',
    async (end) => {
      const contacts = cells('contact', CONTACTS, 2);
      const companies = cells('company', COMPANIES, 2);
      const projectId = await project([
        ['contacts.xlsx', book(['Sheet1', CONTACTS, ...contacts])],
        ['companies.xlsx', book(['Sheet1', COMPANIES, ...companies])],
      ]);
      const runId = await start(projectId);
      // The first workbook is through; of the second the table is begun and its page written.
      for (let n = 0; n < 3; n++) await slice(runId, { sliceMs: 0 });
      expect(await endsOf(projectId)).toEqual([
        ['contacts.xlsx', 'staged'],
        ['companies.xlsx', 'uploaded'],
      ]);
      expect((await tablesOf(projectId)).map(({ state }) => state)).toEqual(['ready', 'staging']);
      if (end === 'cancelled') {
        ok(await as('runs.cancel', { projectId, runId }));
        await slice(runId);
      } else {
        reader.before = async () => {
          throw new Error('broken');
        };
        const last = { ...contextOf(runId), lastAttempt: true };
        await expect(runIntakeCollect(last)).rejects.toThrow('broken');
        reader.before = undefined;
      }
      expect((await runNow(runId)).state).toBe(end);
      expect(await saidOf(projectId), 'both tables were new').toEqual([]);
      expect(await collect(projectId)).toMatchObject(DONE);
      expect(await rowsByKey(projectId)).toEqual({ Sheet1: contacts, Sheet1_2: companies });
      // Half a table that no import could use yet.
      expect(await saidOf(projectId)).toEqual([
        { table: 'Sheet1_2', by: 'signature', rowsBefore: 0, rowsAfter: 2 },
      ]);
    },
  );

  it('a run killed before any commit says each replacement once, with the rows of before', async () => {
    const old = cells('old', CONTACTS, 3);
    const projectId = await project([
      ['contacts.xlsx', book(['Sheet1', CONTACTS, ...old], ['Notes', ['Note'], ['n'], ['m']])],
    ]);
    await collect(projectId);
    const wider = [...CONTACTS, 'Web'];
    const corrected = cells('new', wider, 4);
    const companies = cells('company', COMPANIES, 1);
    await add(
      projectId,
      ['contacts.xlsx', book(['Notes', ['Note'], ['k']], ['Sheet1', wider, ...corrected])],
      // A new table, which a second begin finds: it replaces nothing.
      ['companies.xlsx', book(['Sheet1', COMPANIES, ...companies])],
    );
    const runId = await start(projectId);
    const states = new Set<string>();
    let commits = 0;
    let kills = 0;
    let dies = 0;
    const undo = registerPreCommitCheck(async (change) => {
      if (change.actor.requestId.startsWith('job:') && ++commits === dies)
        throw new Error('killed');
    });
    try {
      // The first, second or third commit of a slice dies, in turns: a begin alone is lost too.
      for (let isOver = false; !isOver; ) {
        dies = commits + (kills % 3) + 1;
        try {
          isOver = !(await slice(runId, {}));
        } catch (error) {
          expect(error).toMatchObject({ message: 'killed' });
          kills++;
        }
        const said = await saidOf(projectId);
        states.add(said.map((s: Record<string, unknown>) => Object.values(s).join(' ')).join());
      }
      expect(kills).toBeGreaterThan(5);
    } finally {
      undo();
    }
    expect(await runNow(runId)).toMatchObject(DONE);
    expect(await saidOf(projectId)).toEqual([
      { table: 'Notes', by: 'signature', rowsBefore: 2, rowsAfter: 1 },
      { table: 'Sheet1', by: 'file_name', rowsBefore: 3, rowsAfter: 4 },
    ]);
    expect(
      [...states].some((s) => s.includes('3 0')),
      'seen while it was read',
    ).toBe(true);
    const all = await rowsByKey(projectId);
    expect(all.Sheet1).toEqual(corrected);
    expect(all.Sheet1_2).toEqual(companies);
  });

  it('a file that fails halfway leaves nothing in the place of what it replaced', async () => {
    const projectId = await project();
    const sheets = (n: number) =>
      book(['A', ['x'], ...cells('a', ['x'], n)], ['B', ['y'], ...cells('b', ['y'], n)]);
    await add(projectId, ['book.xlsx', sheets(2)]);
    await collect(projectId);
    await add(projectId, ['book.xlsx', sheets(3)], ['last.xlsx', book(['C', ['y'], ['c']])]);
    const runId = await start(projectId);
    let isFailed = false;
    await drive(runId, { sliceMs: 0 }, async (n) => {
      // `A` is through, of `B` its page is still to come.
      if (n === 2) await setLimits({ 'intake.rows': 3 });
      isFailed ||= (await endsOf(projectId))[1]?.[1] === 'too_many_rows';
      if (isFailed) await setLimits({});
    });
    expect(await endsOf(projectId)).toEqual([
      ['book.xlsx', 'staged'],
      ['book.xlsx', 'too_many_rows'],
      ['last.xlsx', 'staged'],
    ]);
    // `B` was free again, and the last file has its columns: named once, with its rows of before.
    expect(await saidOf(projectId)).toEqual([
      { table: 'A', by: 'signature', rowsBefore: 2, rowsAfter: 0 },
      { table: 'B', by: 'signature', rowsBefore: 2, rowsAfter: 1 },
    ]);
    expect((await tablesOf(projectId)).map(({ name, state }) => [name, state])).toEqual([
      ['A', 'stale'],
      ['C', 'ready'],
    ]);
  });
});

describe('slices', () => {
  const FILES: File[] = [
    ['people.csv', csv(3)],
    ['book.xlsx', book(['A', ['x'], ['1'], ['2']], ['Empty', ['y']], ['B', ['z'], ['3']])],
    ['bad.csv', '%PDF-1.7\n'],
    ['keys.json', JSON.stringify([{ id: '1\0' }, { id: '2' }])],
  ];

  it('go on at the row where the last one ended, and read the file again', async () => {
    const n = 2 * STAGE_PAGE_ROWS + 1;
    const projectId = await project([['large.csv', csv(n)]]);
    const runId = await start(projectId);
    const seen: unknown[] = [];
    // Reading takes the whole slice: one page is written all the same.
    let now = 0;
    const slices = await drive(
      runId,
      { sliceMs: 12_000, clock: () => (now += 13_000) },
      async () => {
        const { cursor } = await runNow(runId);
        seen.push([cursor.rowNo, cursor.done, cursor.total]);
      },
    );
    expect(seen).toEqual([
      [STAGE_PAGE_ROWS, STAGE_PAGE_ROWS, n],
      [2 * STAGE_PAGE_ROWS, 2 * STAGE_PAGE_ROWS, n],
      [n, n, n],
    ]);
    expect(slices).toBe(4);
    expect(reader.asked).toHaveLength(4);
    const [table] = await tablesOf(projectId);
    expect(table?.rows.map(([id]) => Number(id))).toEqual(
      Array.from({ length: n }, (_, i) => i + 1),
    );
  });

  it('read another file only in their first quarter', async () => {
    const projectId = await project([
      ['a.csv', 'A\n1\n'],
      ['b.csv', 'B\n1\n'],
    ]);
    const runId = await start(projectId);
    let now = 0;
    reader.before = async () => {
      now += 3000;
    };
    const options = { sliceMs: 12_000, clock: () => now };
    expect(await slice(runId, options)).toEqual({ again: { afterSeconds: 0 } });
    expect(await endsOf(projectId)).toEqual([
      ['a.csv', 'staged'],
      ['b.csv', 'uploaded'],
    ]);
    expect(await slice(runId, options)).toBeUndefined();
  });

  it('a process that dies before any commit changes nothing of the end', async () => {
    const whole = await collected(FILES);
    const expected = [await tablesOf(whole.projectId), await sourcesOf(whole.projectId)];
    let commits = 0;
    let dies = 0;
    const undo = registerPreCommitCheck(async (change) => {
      if (change.actor.requestId.startsWith('job:') && ++commits === dies)
        throw new Error('killed');
    });
    try {
      const projectId = await project(FILES);
      const runId = await start(projectId);
      // Every commit is refused once, then made by the next slice.
      let kills = 0;
      for (let isOver = false; !isOver; ) {
        dies = commits + (kills % 3) + 1;
        try {
          isOver = !(await slice(runId, {}));
        } catch (error) {
          expect(error).toMatchObject({ message: 'killed' });
          kills++;
        }
      }
      expect(kills).toBeGreaterThan(10);
      expect(await runNow(runId)).toMatchObject(DONE);
      expect([await tablesOf(projectId), await sourcesOf(projectId)]).toEqual(expected);
    } finally {
      undo();
    }
  });

  it('a file completed meanwhile waits until the one that is read is through', async () => {
    const projectId = await project([
      ['early.csv', csv(1)],
      ['late.csv', csv(3, 10)],
    ]);
    const setState = (state: string) =>
      sql(
        ws,
        `update tenant.intake_sources set state = $3
          where tenant_id = $1::uuid and project_id = $2::uuid and name = 'early.csv'`,
        [projectId, state],
      );
    await setState('uploading');
    const runId = await start(projectId);
    await drive(runId, { sliceMs: 0 }, async (n) => {
      if (n === 1) await setState('uploaded');
    });
    expect(await endsOf(projectId)).toEqual([
      ['early.csv', 'staged'],
      ['late.csv', 'staged'],
    ]);
    const held = await rowsByKey(projectId);
    expect([held.early?.length, held.late?.length]).toEqual([1, 3]);
  });

  it('reads the files of its own project only, not one a colleague announced first', async () => {
    const theirs = await project([['theirs.csv', csv(2)]], ws.members.sales);
    const mine = await project([['mine.csv', csv(1)]]);
    expect(await collect(mine)).toMatchObject(DONE);
    expect(await endsOf(theirs)).toEqual([['theirs.csv', 'uploaded']]);
    expect(await tablesOf(theirs)).toEqual([]);
    expect((await tablesOf(mine)).map(({ key }) => key)).toEqual(['mine']);
  });

  it('a table marked out of date while it is read is read again from its first row', async () => {
    const n = STAGE_PAGE_ROWS + 1;
    const projectId = await project([['old.csv', csv(1)]]);
    await collect(projectId);
    await add(projectId, ['new.csv', csv(n)]);
    const runId = await start(projectId);
    // Once after the first page, once after the last.
    await drive(runId, { sliceMs: 0 }, async (k) => {
      if (k === 1 || k === 3) await inChange(ws, markStagingStale);
    });
    expect(await runNow(runId)).toMatchObject({ ...DONE, cursor: { done: n, total: n } });
    const [table, ...others] = await tablesOf(projectId);
    expect(table).toMatchObject({ key: 'old', name: 'new', state: 'ready' });
    expect(table?.rows.map(([id]) => Number(id))).toEqual(
      Array.from({ length: n }, (_, i) => i + 1),
    );
    expect(others).toEqual([]);
  });

  it('a slice that was cut off while it read empties no table', async () => {
    const projectId = await project([['people.csv', csv(2)]]);
    await collect(projectId);
    await add(projectId, ['people.csv', csv(1, 10)]);
    const runId = await start(projectId);
    const cut = new AbortController();
    reader.before = async () => cut.abort();
    const ctx = { ...contextOf(runId), signal: cut.signal };
    await expect(runIntakeCollect(ctx)).rejects.toThrow('the slice was cut off');
    // The next run of the job may have the table in its hands already.
    expect(
      (await tablesOf(projectId)).map(({ state, rows: { length } }) => [state, length]),
    ).toEqual([['ready', 2]]);
    reader.before = undefined;
    await drive(runId);
    expect((await rowsByKey(projectId)).people).toEqual([['10', 'Person 10']]);
  });

  it.each([
    ['emptied', 1],
    ['emptied', 2],
    ['written twice', 1],
  ])('a table that another run of the job has %s is read again (slice %i)', async (what, at) => {
    const n = STAGE_PAGE_ROWS + 1;
    const projectId = await project([['large.csv', csv(n)]]);
    const runId = await start(projectId);
    await drive(runId, { sliceMs: 0 }, async (k) => {
      if (k !== at) return;
      if (what === 'emptied') {
        await beginObject(getTenantDb(ws.tenantId), ACTOR, {
          projectId,
          runId,
          name: 'large',
          columns: ['Id', 'Name'],
          empty: true,
        });
      } else {
        // The page landed, but this run read the cursor just before.
        await sql(
          ws,
          `update tenant.intake_runs set cursor = cursor || '{"rowNo":0,"done":0}'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [runId],
        );
      }
    });
    expect(await runNow(runId)).toMatchObject({ ...DONE, cursor: { done: n, total: n } });
    const [table, ...others] = await tablesOf(projectId);
    expect(table).toMatchObject({ key: 'large', state: 'ready' });
    expect(table?.rows.map(([id]) => Number(id))).toEqual(
      Array.from({ length: n }, (_, i) => i + 1),
    );
    expect(others).toEqual([]);
  });

  it('one file at a time in a process: another collect waits its turn', async () => {
    const first = await start(await project([['a.csv', csv(1)]]));
    const second = await start(await project([['b.csv', csv(1)]]));
    let go = () => {};
    const reading = new Promise<void>((resolve) => {
      reader.before = () => {
        resolve();
        return new Promise<void>((done) => {
          go = done;
        });
      };
    });
    const running = slice(first);
    await reading;
    reader.before = undefined;
    expect(await slice(second)).toEqual({ again: { afterSeconds: READ_BUSY_SECONDS } });
    expect(reader.asked).toHaveLength(1);
    go();
    expect(await running).toBeUndefined();
    expect(await slice(second)).toBeUndefined();
    // Also after a read that ended in an error.
    const third = await start(await project([['c.csv', csv(1)]]));
    reader.before = async () => {
      throw new Error('broken');
    };
    await expect(slice(third)).rejects.toThrow('broken');
    reader.before = undefined;
    expect(await slice(third)).toBeUndefined();
  });

  it('a member who leaves midway: `no_access`, and nothing more is read', async () => {
    const leaving = ws.members.sales;
    const projectId = await project(
      [
        ['a.csv', csv(1)],
        ['b.csv', csv(1)],
      ],
      leaving,
    );
    const runId = await start(projectId, leaving);
    expect(await slice(runId, { sliceMs: 0 })).toEqual({ again: { afterSeconds: 0 } });
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        leaving.userId,
      ]),
    );
    const before = reader.asked.length;
    expect(await slice(runId, { sliceMs: 0 })).toBeUndefined();
    expect(await runNow(runId)).toMatchObject({ state: 'failed', error: 'no_access' });
    expect(reader.asked).toHaveLength(before);
    expect(await endsOf(projectId)).toEqual([
      ['a.csv', 'uploaded'],
      ['b.csv', 'uploaded'],
    ]);
  });

  it('an export queued while a large file is read ends first', async () => {
    const projectId = await project([['large.csv', csv(3 * STAGE_PAGE_ROWS)]]);
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
    );
    const scratch = await scratchQueue({ retryDelay: 0 });
    try {
      const { queue } = scratch;
      const dispatch = () => dispatchOnce(queue, { tenantIds: [ws.tenantId], workerIds: [] });
      const runId = await start(projectId);
      let output = '';
      reader.before = async () => {
        reader.before = undefined;
        const { id } = await requestReport(ws, me().userId, { format: 'xlsx', queue: true });
        output = id;
        // Brought to the queue while the slice works, as a worker does once a second.
        await dispatch();
      };
      const order: string[] = [];
      for (;;) {
        await dispatch();
        const [job] = await queue.fetch('bulk');
        if (!job) break;
        const { job: name } = job.data as { job: string };
        // The job as it is registered has slices of 12 s, in which this file would be through.
        if (name === COLLECT_JOB) vi.spyOn(Date, 'now').mockImplementation(fastClock());
        const outcome = await runJob(job, { queue }).finally(() => vi.restoreAllMocks());
        if (name === COLLECT_JOB || name === 'reports.export.xlsx')
          order.push(`${name} ${outcome}`);
      }
      expect(order.slice(0, 2)).toEqual([`${COLLECT_JOB} again`, 'reports.export.xlsx done']);
      expect(order.at(-1)).toBe(`${COLLECT_JOB} done`);
      expect(order.length).toBeGreaterThan(3);
      const [exported] = await sql<{ state: string }>(
        ws,
        'select state from tenant.print_outputs where tenant_id = $1::uuid and id = $2::uuid',
        [output],
      );
      expect(exported).toEqual({ state: 'done' });
      expect(await runNow(runId)).toMatchObject(DONE);
      expect((await tablesOf(projectId))[0]?.rows).toHaveLength(3 * STAGE_PAGE_ROWS);
    } finally {
      await scratch.drop();
    }
  });
});

describe('intake.tables.get', () => {
  it('answers the columns, what they hold, and the first rows with a cell for each column', async () => {
    const long = 'x'.repeat(SHOWN_CELL_MAX + 1);
    const { projectId } = await collected([
      ['people.csv', `${csv(30)}31,${long}\n`],
      ['wide.json', JSON.stringify([{ a: '1', b: long }, { c: '3' }])],
    ]);
    const get = (object: string, count?: number) =>
      as('tables.get', { projectId, object, ...(count === undefined ? {} : { rows: count }) });
    const seen = ok(await get('people', 20));
    expect(seen.columns).toEqual(['Id', 'Name']);
    expect(seen.profiles).toMatchObject([
      { index: 0, name: 'Id', filled: 31 },
      { index: 1, name: 'Name', filled: 31 },
    ]);
    expect(seen.rows).toHaveLength(20);
    expect(seen.rows[19]).toEqual(['20', 'Person 20']);
    expect(ok(await get('people', 0)).rows).toEqual([]);
    expect(ok(await get('people')).rows).toEqual([]);
    expect(ok(await get('wide', 5)).rows).toEqual([
      ['1', long.slice(0, SHOWN_CELL_MAX), null],
      [null, null, '3'],
    ]);
    // A row that is stored shorter than the columns.
    await sql(
      ws,
      `update tenant.intake_rows set cells = '["only"]'
        where tenant_id = $1::uuid and project_id = $2::uuid and object_no = 1 and row_no = 1`,
      [projectId],
    );
    expect(ok(await get('people', 1)).rows).toEqual([['only', null]]);
    for (const count of [21, -1, 1.5]) expect((await get('people', count)).status).toBe(400);
    for (const object of ['', 'none', 'peo\0ple', 'x'.repeat(5000)]) {
      expect(refusalOf(await get(object, 1)), object.slice(0, 9)).toBe('NOT_FOUND');
    }
  });

  it('only of a table that is `ready`', async () => {
    const { projectId } = await collected([['people.csv', csv(1)]]);
    for (const state of ['staging', 'stale']) {
      await sql(
        ws,
        `update tenant.intake_objects set state = $3
          where tenant_id = $1::uuid and project_id = $2::uuid`,
        [projectId, state],
      );
      expect(refusalOf(await as('tables.get', { projectId, object: 'people' }))).toBe(
        `CONFLICT object_${state}`,
      );
    }
  });
});

/** A clock on which 13 seconds pass between two looks. */
function fastClock(): () => number {
  let now = performance.timeOrigin + performance.now();
  return () => {
    now += 13_000;
    return Math.round(now);
  };
}
