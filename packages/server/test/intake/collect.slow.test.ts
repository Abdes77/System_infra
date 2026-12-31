// KPI "Staging" (autobuild/SPEC.md, "KPIs"; docs/design/part-40-core.md 5.1): 250,000 rows of 10
// columns, from the upload link through the scan and the job, in at most 600 s of job time; the same
// collect killed at 20 points between two commits ends with the same rows. Then the largest files
// the server's limits allow, in several shapes: each slice of reading one stays under 18 s of the 20
// a run of a job has. A slow test: collected only with `ERP_SLOW_TESTS=1` (vitest.config.ts).
//
// The rows are Excel, the slowest format to read. One file may hold 1,500,000 cells
// (`FILE_MAX.cells`), so they come as two files of 125,000 rows.
import { readFileSync, writeFileSync } from 'node:fs';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { INTAKE_LIMITS } from '@erp/config';
import { commitChange, getTenantDb, registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { zipped } from '../../../intake-files/test/make/archive.ts';
import {
  type CellXml,
  num,
  parts,
  row,
  shared,
  text,
} from '../../../intake-files/test/make/workbook.ts';
import { FILE_MAX } from '../../src/intake/collect.ts';
import { COLLECT_JOB } from '../../src/intake/store.ts';
import { runIntakeCollect } from '../../src/jobs/intake-collect.ts';
import { testApp } from '../../src/testing.ts';
import { sha256Hex, useLocalStore } from '../files/support.ts';
import type { Workspace } from '../procedures/support.ts';
import { call, intakeWorkspace, sql } from './support.ts';

const ROWS = 250_000;
const COLUMNS = 10;
const FILES = 2;
const KILLS = 20;
const SEED = 20_261_223;

type File = [name: string, bytes: Uint8Array];
let ws: Workspace;

beforeAll(async () => {
  useLocalStore();
  ws = await intakeWorkspace();
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  // Over a million rows, some 700 MB: other suites copy the whole test database.
  await sql(ws, 'delete from tenant.intake_rows where tenant_id = $1::uuid', []);
  await withConn('migrator', 'tenant', (c) => c.query('vacuum tenant.intake_rows'));
}, 300_000);

const say = (line: string) => process.stdout.write(`${line}\n`);

/** Numbers from 0 to 1, the same ones every time (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

// ---------- files ----------

const word = (i: number): string =>
  `Value ${(Math.imul(i, 2_654_435_761) >>> 0).toString(36)} text`;
/** A number, a text, a decimal and a day, in turns. */
const mixed = (r: number, c: number): CellXml =>
  [num(r * c), text(word(r * 31 + c)), num((r * 7 + c) / 100), num(44_000 + (r % 900), 1)][
    c % 4
  ] as CellXml;
const across = (n: number, cell: (c: number) => CellXml): CellXml[] =>
  Array.from({ length: n }, (_, c) => cell(c));
const book = (
  rows: number,
  columns: number,
  cell: (r: number, c: number) => CellXml,
  texts?: string[],
): Uint8Array =>
  zipped(
    parts({
      sheets: [
        {
          name: `Sheet of ${rows} by ${columns}`,
          rows: [
            row(1, ...across(columns, (c) => text(`Column ${c}`))),
            ...Array.from({ length: rows }, (_, i) =>
              row(i + 2, ...across(columns, (c) => cell(i + 1, c))),
            ),
          ].join(''),
        },
      ],
      formats: [14],
      ...(texts && { shared: texts.map((t) => `<t>${t}</t>`) }),
    }),
    1,
  );

// ---------- a collect ----------

/** The files go in as a browser sends them: announced, sent to the signed link, completed. */
async function upload(files: File[]): Promise<string> {
  const { session } = ws.members.admin;
  const ask = async (path: string, input: unknown) => {
    const reply = await call(ws, session, `intake.${path}`, input);
    expect(reply.status, JSON.stringify(reply.data)).toBe(200);
    return reply.data;
  };
  const { projectId } = await ask('projects.create', { name: 'Staging' });
  for (const [name, bytes] of files) {
    const { sourceId, upload: link } = await ask('files.start', {
      projectId,
      name,
      size: bytes.byteLength,
      sha256: sha256Hex(bytes),
    });
    const sent = await testApp().fetch(
      new Request(new URL(link.url, `https://${ws.host}`), {
        method: link.method,
        headers: link.headers,
        body: bytes as BodyInit,
      }),
    );
    expect(sent.status).toBe(200);
    await ask('files.complete', { projectId, sourceId });
  }
  await ask('collect.start', { projectId });
  return projectId;
}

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

const peakMb = (): number =>
  Number(/VmHWM:\s+(\d+)/.exec(readFileSync('/proc/self/status', 'utf8'))?.[1]) / 1024;
setFlagsFromString('--expose_gc');
const collectGarbage = runInNewContext('gc') as () => void;
// Off again: the flag is the process's, and threads that later files start would have a global `gc`.
setFlagsFromString('--no-expose_gc');
/**
 * Lets the peak begin again at what the process holds now. The files were made in this process too:
 * what making them left is given back first, and what cannot be is told as `before`.
 */
async function forgetPeak(): Promise<number> {
  for (let i = 0; i < 5; i++) {
    collectGarbage();
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  writeFileSync('/proc/self/clear_refs', '5');
  return peakMb();
}

interface Measured {
  /** Milliseconds of each slice. */
  slices: number[];
  kills: number;
  peak: number;
  before: number;
}
/** Runs the job of the project's run, slice by slice, to its end; `killed` slices are run again. */
async function collect(projectId: string): Promise<Measured> {
  const [run] = await sql<{ id: string }>(
    ws,
    'select id::text as id from tenant.intake_runs where tenant_id = $1::uuid and project_id = $2::uuid',
    [projectId],
  );
  const before = await forgetPeak();
  const slices: number[] = [];
  let kills = 0;
  for (let isOver = false; !isOver; ) {
    const started = performance.now();
    try {
      isOver = !(await runIntakeCollect(contextOf(run?.id as string)));
    } catch (error) {
      expect(error).toMatchObject({ message: 'killed' });
      kills++;
    }
    slices.push(Math.round(performance.now() - started));
  }
  const measured = { slices, kills, peak: Math.round(peakMb()), before: Math.round(before) };
  const [end] = await sql(
    ws,
    `select r.state, r.error_code, array(select distinct coalesce(s.error_code, s.state)
              from tenant.intake_sources s where s.project_id = r.project_id) as sources
       from tenant.intake_runs r where r.tenant_id = $1::uuid and r.id = $2::uuid`,
    [run?.id],
  );
  expect(end).toEqual({ state: 'done', error_code: null, sources: ['staged'] });
  return measured;
}
const sum = (list: number[]): number => list.reduce((a, b) => a + b, 0);

/** How many rows the project holds, and one hash of all of them in their order. */
const contentOf = async (projectId: string) =>
  (
    await sql<{ rows: number; hash: string }>(
      ws,
      `select count(*)::int as rows,
              md5(string_agg(md5(row_no || cells::text), '' order by object_no, row_no)) as hash
         from tenant.intake_rows where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    )
  )[0];

/** The megabytes of a table like `intake_rows`, with its indexes, that holds this project alone. */
const sizeOf = (projectId: string): Promise<{ table: number; indexes: number }> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query('create temp table staged (like tenant.intake_rows including all)');
      await c.query(
        'insert into staged select * from tenant.intake_rows where tenant_id = $1::uuid and project_id = $2::uuid',
        [ws.tenantId, projectId],
      );
      const [size] = await c.query<{ table: number; indexes: number }>(
        `select round(pg_table_size('staged') / 1e6)::float8 as table,
                round(pg_indexes_size('staged') / 1e6)::float8 as indexes`,
      );
      return size as { table: number; indexes: number };
    } finally {
      await c.query('rollback');
    }
  });

it(`stages ${ROWS} rows of ${COLUMNS} columns, and the same when it is killed ${KILLS} times`, async () => {
  const each = ROWS / FILES;
  const files = Array.from(
    { length: FILES },
    (_, f): File => [`rows-${f}.xlsx`, book(each, COLUMNS, (r, c) => mixed(f * each + r, c))],
  );
  let landed = 0;
  let points: number[] = [];
  const undo = registerPreCommitCheck(async (change) => {
    if (!change.actor.requestId.startsWith('job:')) return;
    if (points[0] !== undefined && landed >= points[0]) {
      points.shift();
      throw new Error('killed');
    }
    landed++;
  });
  try {
    const whole = await upload(files);
    const measured = await collect(whole);
    const expected = await contentOf(whole);
    expect(expected?.rows).toBe(ROWS);
    const seconds = sum(measured.slices) / 1000;
    const size = await sizeOf(whole);
    say(
      `Staging: ${ROWS} rows x ${COLUMNS} columns in ${FILES} workbooks: ${seconds.toFixed(1)} s of job time in ` +
        `${measured.slices.length} slices, the longest ${Math.max(...measured.slices)} ms, ${landed} commits; ` +
        `intake_rows ${size.table} MB and its indexes ${size.indexes} MB; peak ${measured.peak} MB (${measured.before} before)`,
    );
    expect(seconds).toBeLessThanOrEqual(600);

    // Between any two commits: before the first, and before the last ones too.
    const random = seeded(SEED);
    const chosen = new Set<number>();
    while (chosen.size < KILLS) chosen.add(Math.floor(random() * landed));
    points = [...chosen].sort((a, b) => a - b);
    const shown = points.join(', ');
    landed = 0;
    const killed = await upload(files);
    const again = await collect(killed);
    say(
      `Staging, killed after commit ${shown} (seed ${SEED}): ${(sum(again.slices) / 1000).toFixed(1)} s in ${again.slices.length} runs`,
    );
    expect(again.kills).toBe(KILLS);
    expect(await contentOf(killed)).toEqual(expected);
  } finally {
    undo();
  }
}, 1_800_000);

const LONG = 'x'.repeat(790);
const TEXTS = 300_000;
it.each<[shape: string, file: () => File]>([
  ['long', () => ['long.xlsx', book(FILE_MAX.cells / 20, 20, mixed)]],
  ['wide', () => ['wide.xlsx', book(FILE_MAX.cells / 500, 500, mixed)]],
  [
    'shared strings',
    () => [
      'shared.xlsx',
      book(
        FILE_MAX.cells / 20,
        20,
        (r, c) => (c % 5 === 4 ? num(r) : shared((r * 20 + c) % TEXTS)),
        Array.from({ length: TEXTS }, (_, i) => word(i)),
      ),
    ],
  ],
  [
    'workbooks in a zip',
    () => [
      'books.zip',
      zipped(
        Array.from({ length: 10 }, (_, i) => [`${i}.xlsx`, book(FILE_MAX.cells / 100, 10, mixed)]),
        1,
      ),
    ],
  ],
  [
    // The text files of a zip may unpack to `maxBytes` together, the most bytes of any one file.
    'text in a zip',
    () => {
      const line = `${LONG},b\n`;
      const lines = Math.floor(INTAKE_LIMITS.fileBytes.default / line.length) - 1;
      return ['text.zip', zipped([['a.csv', `A,B\n${line.repeat(lines)}`]])];
    },
  ],
])(
  'the largest file of its shape, %s: every slice under 18 s',
  async (shape, file) => {
    let made: File | undefined = file();
    const megabytes = (made[1].length / 1e6).toFixed(1);
    const projectId = await upload([made]);
    made = undefined;
    const { slices, peak, before } = await collect(projectId);
    const content = await contentOf(projectId);
    say(
      `Memory: ${shape}, ${megabytes} MB, ${content?.rows} rows: slices ` +
        `${slices.join(', ')} ms; peak ${peak} MB (${before} before)`,
    );
    expect(Math.max(...slices)).toBeLessThan(18_000);
  },
  600_000,
);
