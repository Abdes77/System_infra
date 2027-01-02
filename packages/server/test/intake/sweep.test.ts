// The daily clean-up (TIMPS1S10a; docs/design/part-40-core.md C20, 5.4 and 5.7; autobuild/SPEC.md
// Q40.111): what `intake.sweep` ends, deletes and leaves, each part on the day before and the day
// after. The rows are of now and the clock of the job is moved forward. Every sweep of these tests is
// followed by a second one at the same time, which must write nothing (`sweep`). That nothing of
// another workspace changes is `isolation-jobs/intake.ts`.
import { getTenantDb, type JsonObject, registerPreCommitCheck, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { type JobResult, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import { cancelImport } from '../../src/imports/start.ts';
import { registerIntakeJobs } from '../../src/intake/jobs.ts';
import {
  createProject,
  markStagingStale,
  moveRun,
  RUN_JOBS,
  type RunKind,
  type RunState,
  saveCursor,
} from '../../src/intake/store.ts';
import { addSource } from '../../src/intake/uploads.ts';
import { sweepFiles } from '../../src/jobs/file-jobs.ts';
import {
  IMPORT_SETTLES_SECONDS,
  marksOf,
  runIntakeSweep,
  SWEEP_ROWS,
} from '../../src/jobs/intake-sweep.ts';
import { contextOf } from '../files/jobs-support.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import { DEAL, type Workspace } from '../procedures/support.ts';
import { handedLoad, oldEnd, whatIsLeft, writeSome } from './load-support.ts';
import { addRun, call, inChange, intakeWorkspace, logOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** When the store fails to remove bytes: before they are gone, or after. */
const store = vi.hoisted(() => ({ fails: '' as '' | 'before' | 'after' }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return {
    ...real,
    objectStore: () => {
      const local = real.objectStore();
      if (!local) return local;
      const remove: typeof local.remove = async (ref) => {
        if (store.fails !== 'before') await local.remove(ref);
        if (store.fails !== '') throw new real.ObjectStoreError('store_failed', 'remove failed');
      };
      return { ...local, remove };
    },
  };
});
const { objectStore } = await import('../../src/adapters/object-store.ts');

const HOURS = 1 / 24;
const TABLES = [
  'projects',
  'runs',
  'sources',
  'objects',
  'source_info',
  'rows',
  'keys',
  'links',
  'writes',
  'setup',
] as const;
type Table = (typeof TABLES)[number];

let ws: Workspace;
let db: TenantDb;
/** What the job logged as an error. */
const errors: string[] = [];

beforeAll(async () => {
  useLocalStore();
  vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args.join(' ')));
  // With the import of records: without it no import is at work for long, see load.test.ts.
  ws = await intakeWorkspace(['records.csv']);
  db = getTenantDb(ws.tenantId);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
  resetJobs();
  registerIntakeJobs();
}, 120_000);
beforeEach(async () => {
  store.fails = '';
  errors.length = 0;
  for (const table of TABLES) {
    await sql(ws, `delete from tenant.intake_${table} where tenant_id = $1::uuid`);
  }
  await sql(ws, `delete from tenant.file_objects where tenant_id = $1::uuid`);
  await sql(ws, `delete from tenant.imports where tenant_id = $1::uuid`);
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
  vi.restoreAllMocks();
}, 30_000);

// ---------- the job ----------

/** One run of the job, `days` from now. */
const once = (days: number, sliceMs?: number, handle: TenantDb = db): Promise<JobResult> => {
  const at = Date.now() + days * 86_400_000;
  return runIntakeSweep(contextOf('intake.sweep', handle, undefined), {
    clock: () => at,
    ...(sliceMs === undefined ? {} : { sliceMs }),
  });
};
const logged = async () => (await logOf(ws)).length;

/** The whole sweep `days` from now; a second one writes nothing. What the first answered last. */
async function sweep(days: number, sliceMs?: number): Promise<{ last: JobResult; runs: number }> {
  let last: JobResult;
  let runs = 0;
  do {
    last = await once(days, sliceMs);
    runs++;
  } while (last?.again?.afterSeconds === 0 && runs < 100);
  const before = await logged();
  expect(await once(days)).toEqual(last);
  expect(await logged(), 'entries and events a second sweep wrote').toBe(before);
  return { last, runs };
}
/** A sweep that writes nothing at all. */
async function idle(days: number): Promise<void> {
  const before = await logged();
  expect(await once(days)).toBeUndefined();
  expect(await logged(), 'entries and events the sweep wrote').toBe(before);
}

// ---------- rows ----------

const actor = () => ({ userId: ws.members.admin.userId, staffId: null, requestId: 'sweep-test' });
const project = () =>
  createProject(db, actor(), {
    userId: ws.members.admin.userId,
    name: 'Old system',
    limits: { 'intake.projects': 1000 },
  });
const set = (table: Table, id: string, what: string, params: unknown[] = []) =>
  sql(
    ws,
    `update tenant.intake_${table} set ${what} where tenant_id = $1::uuid and id = $2::uuid`,
    [id, ...params],
  );
const remove = (projectId: string) => set('projects', projectId, `state = 'removing'`);

/** An uploaded file of the project with its bytes; the id of its row in `file_objects`. */
async function upload(projectId: string, state = 'uploaded'): Promise<string> {
  const { sourceId } = await addSource(db, actor(), {
    projectId,
    name: 'people.csv',
    bytes: bytesOf('Id,Name\n1,Ada\n'),
    limits: {},
  });
  const [source] = await sql<{ file: string }>(
    ws,
    `update tenant.intake_sources set state = $3 where tenant_id = $1::uuid and id = $2::uuid
      returning file_id::text as file`,
    [sourceId, state],
  );
  return source?.file as string;
}
/** `status`, whether `deleted_at` is set, and whether the bytes are there. */
async function fileOf(id: string) {
  const [row] = await sql<{ status: string; deleted: boolean }>(
    ws,
    `select status, deleted_at is not null as deleted from tenant.file_objects
      where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );
  const stat = await objectStore()?.stat({ tenantId: ws.tenantId, fileId: id });
  return [row?.status, row?.deleted, stat !== null];
}
const KEPT = ['scanning', false, true];
const GONE = ['failed', true, false];

/** Table `no` of the project with `rows` rows, a key for each, and a page of the source. */
async function stage(projectId: string, rows = 2, no = 1, state = 'ready'): Promise<void> {
  const at = [projectId, no];
  await sql(
    ws,
    `insert into tenant.intake_objects
       (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes, profiles, state)
     values ($1::uuid, $2::uuid, $3::int, 'table ' || $3::int, 'People', '["Name"]', 's', $4::int, 9,
             '[{"examples": ["Ada"]}]', $5)`,
    [...at, rows, state],
  );
  await sql(
    ws,
    `insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
     select $1::uuid, $2::uuid, $3::int, n, '["Ada"]' from generate_series(1, $4::int) n`,
    [...at, rows],
  );
  await sql(
    ws,
    `insert into tenant.intake_keys (tenant_id, project_id, object_no, column_no, key_hash, row_no)
     select $1::uuid, $2::uuid, $3::int, 1, 'h' || n, n from generate_series(1, least($4::int, 5)) n`,
    [...at, rows],
  );
  await sql(
    ws,
    `insert into tenant.intake_source_info (tenant_id, project_id, kind, seq, items, run_id)
     values ($1::uuid, $2::uuid, 'users', $3::int, '["Ada"]', $4::uuid)`,
    [...at, newId()],
  );
}

/** What the workspace lacks for the project, as proposed. */
const setUp = (projectId: string) =>
  sql(
    ws,
    `insert into tenant.intake_setup
       (tenant_id, project_id, revision, state, wishes, items, plan_version)
     values ($1::uuid, $2::uuid, $3::uuid, 'proposed', '{}', '[]', 1)`,
    [projectId, newId()],
  );

/** How many rows of the project stand in each table; tables without any are left out. */
async function rowsOf(projectId: string): Promise<Partial<Record<Table, number>>> {
  const count = (table: Table) => {
    if (table === 'projects') return `id = $2::uuid`;
    if (table !== 'writes') return `project_id = $2::uuid`;
    return `run_id in (select id from tenant.intake_runs where project_id = $2::uuid)`;
  };
  const rows = await sql<{ name: Table; n: number }>(
    ws,
    TABLES.map(
      (table) => `select '${table}' as name, count(*)::int as n from tenant.intake_${table}
                   where tenant_id = $1::uuid and ${count(table)}`,
    ).join(' union all '),
    [projectId],
  );
  return Object.fromEntries(rows.filter((r) => r.n > 0).map((r) => [r.name, r.n]));
}

const run = (projectId: string, state: RunState, kind: RunKind = 'collect') =>
  addRun(ws, { projectId, kind, state });
async function runOf(id: string) {
  const [row] = await sql<{ state: RunState; code: string | null; ended: boolean; asked: boolean }>(
    ws,
    `select state, error_code as code, finished_at is not null as ended,
            asked_at is not null as asked
       from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );
  return row;
}
/** How often the event of the run's job was sent. */
const sent = async (runId: string): Promise<number> =>
  (await logOf(ws, runId)).filter((l) => l.log === 'event' && l.name.startsWith('job.')).length;

/** Rows of a run's ledger, each with a link, in state `state`. */
async function hand(
  projectId: string,
  runId: string,
  state: 'handed' | 'written' = 'written',
  importId: string | null = null,
  rows = 1,
): Promise<void> {
  await sql(
    ws,
    `insert into tenant.intake_writes (tenant_id, command_id, run_id, seq, import_id, line, object_no,
            row_no, type_id, record_id, source_object, source_key, state)
     select $1::uuid, gen_random_uuid(), $2::uuid, n, $3::uuid, n, 1, n, $4::uuid,
            gen_random_uuid(), 'People', 'i:' || n, $5
       from generate_series(1, $6::int) n`,
    [runId, importId, DEAL, state, rows],
  );
  if (state !== 'written') return;
  // A load that is over and settled was closed by whoever ended it (`closeLoad`).
  await set('runs', runId, `counts = '{"objects": {}}'`);
  await sql(
    ws,
    `insert into tenant.intake_links
       (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version, run_id)
     select $1::uuid, $2::uuid, source_object, source_key, type_id, record_id, 1, run_id
       from tenant.intake_writes where tenant_id = $1::uuid and run_id = $3::uuid`,
    [projectId, runId],
  );
}
const ledgerStates = async (runId: string) =>
  (
    await sql<{ state: string }>(
      ws,
      `select state from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid
        order by seq`,
      [runId],
    )
  ).map((r) => r.state);

/** An import in `status`, which ended just now unless it is at work. */
async function addImport(status: string): Promise<string> {
  const id = newId();
  await sql(
    ws,
    `insert into tenant.imports
       (tenant_id, id, type_id, mode, status, header, rows, created_by, finished_at)
     values ($1::uuid, $2::uuid, $3::uuid, 'upsert', $4, '["id"]', 1, $5::uuid,
             case when $4 not in ('queued', 'running') then now() end)`,
    [id, DEAL, status, ws.members.admin.userId],
  );
  return id;
}

/** Days since the last invoice went unpaid; from 14 the workspace is `restricted`. */
const lateBy = (days: number | null) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, now() - make_interval(days => $2::int), now())
       on conflict (tenant_id) do update
         set past_due_since = excluded.past_due_since, updated_at = now()`,
      [ws.tenantId, days],
    ),
  );

// ---------- the parts ----------

describe('runs that stand still', () => {
  it('get their event again after an hour, once an hour at most, and keep their state', async () => {
    const id = await run(await project(), 'running');
    await idle(0.9 * HOURS);
    expect(await sweep(1.1 * HOURS)).toEqual({ last: undefined, runs: 1 });
    expect(await runOf(id)).toEqual({ state: 'running', code: null, ended: false, asked: true });
    expect(await sent(id)).toBe(1);
    await sweep(1);
    expect(await sent(id)).toBe(2);
  });

  it('fail as `stalled` after 8 days when the event of the day before brought nothing', async () => {
    const id = await run(await project(), 'queued');
    const cancelled = await run(await project(), 'running');
    await set('runs', cancelled, 'cancel_requested = true');
    for (let day = 1; day <= 7; day++) await sweep(day + 0.5);
    expect(await sent(id)).toBe(7);
    expect(await runOf(id)).toMatchObject({ state: 'queued' });
    await sweep(8.5);
    expect(await sent(id)).toBe(7);
    expect(await runOf(id)).toEqual({
      state: 'failed',
      code: 'stalled',
      ended: true,
      asked: false,
    });
    expect(await runOf(cancelled)).toMatchObject({ state: 'cancelled', code: null, ended: true });
  });

  it('that waited for weeks in a workspace that could not write are asked first', async () => {
    const waits = await run(await project(), 'running');
    const moves = await run(await project(), 'running');
    const askedBefore = await run(await project(), 'running');
    // Asked once, then the workspace was `restricted` for weeks.
    await set('runs', askedBefore, `asked_at = now() + interval '2 hours'`);
    try {
      await lateBy(15);
      await idle(20);
    } finally {
      await lateBy(null);
    }
    await sweep(20);
    for (const id of [waits, moves, askedBefore]) {
      expect(await runOf(id)).toMatchObject({ state: 'running', asked: true });
      expect(await sent(id)).toBe(1);
    }
    // The next slice of one comes.
    const [moved] = await sql<{ project_id: string }>(
      ws,
      'select project_id::text from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
      [moves],
    );
    const at = { projectId: moved?.project_id as string, runId: moves };
    await inChange(ws, (tx) => moveRun(tx, at, { state: 'running' }));
    expect(await runOf(moves)).toMatchObject({ asked: false });
    await sweep(21);
    expect(await runOf(waits)).toMatchObject({ state: 'failed', code: 'stalled' });
    expect(await runOf(moves)).toMatchObject({ state: 'running', asked: true });
    await inChange(ws, (tx) => saveCursor(tx, { ...at, cursor: { done: 1 } }));
    expect(await runOf(moves)).toMatchObject({ asked: false });
  });

  it('of a kind without a job are asked nothing, and end after the 8 days', async () => {
    const id = await run(await project(), 'queued', 'people');
    expect(RUN_JOBS.people).toBeUndefined();
    await idle(7.9);
    await sweep(8.1);
    expect(await runOf(id)).toMatchObject({ state: 'failed', code: 'stalled' });
    expect(await sent(id)).toBe(0);
  });

  it('while their import is at work are left; once it has ended or is gone they get their event', async () => {
    const importId = await addImport('running');
    const id = await run(await project(), 'running', 'load');
    await set('runs', id, 'batch_import_id = $3::uuid', [importId]);
    await idle(6);
    await idle(9);
    await sql(ws, `update tenant.imports set status = 'failed' where tenant_id = $1::uuid`);
    await sweep(9);
    expect(await sent(id)).toBe(1);
    const gone = await run(await project(), 'running', 'load');
    await set('runs', gone, 'batch_import_id = $3::uuid', [newId()]);
    await sweep(2 * HOURS);
    expect(await sent(gone)).toBe(1);
  });
});

describe('paused runs', () => {
  it('are never `stalled`, and cancelled after 30 days without activity; then the staging goes', async () => {
    const projectId = await project();
    await stage(projectId);
    const id = await run(projectId, 'paused');
    const table = { objectNo: 1, table: 'a', by: 'signature', rowsBefore: 2, rowsAfter: 0 };
    const replaced = { tables: [table], more: [] };
    await set('runs', id, 'progress = $3::jsonb', [JSON.stringify({ replaced })]);
    await idle(29);
    const touched = await project();
    const kept = await run(touched, 'paused');
    await set('projects', touched, `touched_at = now() + interval '20 days'`);
    await sweep(31);
    expect(await runOf(id)).toMatchObject({ state: 'cancelled', code: null, ended: true });
    expect(await rowsOf(projectId)).toEqual({ projects: 1, runs: 1 });
    // Its progress went with the staging; what it replaced is still told.
    const [left] = await sql(
      ws,
      'select progress, counts from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
      [id],
    );
    expect(left).toEqual({ progress: {}, counts: { replaced } });
    expect(await runOf(kept)).toMatchObject({ state: 'paused', ended: false });
  });

  // TIMPS1-F7: settling reads the staged rows, so they stay as long as the import may write.
  it('a paused load is left while its import is at work, then settled, ended and cleared', async () => {
    const load = await handedLoad(ws, ['Acme', 'Bolt', 'Coil']);
    await writeSome(ws, load.importId, 1);
    await set('runs', load.runId, `state = 'paused'`);
    const before = await rowsOf(load.projectId);
    expect(before).toMatchObject({ rows: 3, objects: 1, writes: 3 });
    await idle(31);
    expect(await rowsOf(load.projectId)).toEqual(before);
    expect(await whatIsLeft(ws, load)).toMatchObject({ run: ['paused', null], import: 'running' });

    // Cancelled a moment ago, the import may still write: the load is not ended yet.
    await inChange(ws, (tx) => cancelImport(tx, load.importId));
    expect((await sweep(31)).last).toEqual({ again: { afterSeconds: IMPORT_SETTLES_SECONDS } });
    expect(await rowsOf(load.projectId)).toEqual(before);
    await oldEnd(ws, load.importId);
    expect((await sweep(31)).last).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual({
      ...{ run: ['cancelled', null], import: 'cancelled' },
      ...{ rows: ['written', 'refused', 'refused'], links: ['i:1'] },
    });
    expect(await rowsOf(load.projectId)).toEqual({ projects: 1, runs: 1, links: 1, writes: 3 });
  });

  it('nor goes the staging of a load that ended while its import is at work', async () => {
    const load = await handedLoad(ws, ['Acme', 'Bolt']);
    await writeSome(ws, load.importId, 1);
    await set('runs', load.runId, `state = 'failed', finished_at = now() + interval '20 days'`);
    const before = await rowsOf(load.projectId);
    await idle(31);
    expect(await rowsOf(load.projectId)).toEqual(before);
    await inChange(ws, (tx) => cancelImport(tx, load.importId));
    await oldEnd(ws, load.importId);
    expect((await sweep(31)).last).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toMatchObject({
      ...{ rows: ['written', 'refused'], links: ['i:1'] },
    });
    expect(await rowsOf(load.projectId)).toEqual({ projects: 1, runs: 1, links: 1, writes: 2 });
  });
});

describe('what ended runs wrote', () => {
  it('is settled, some minutes after their import ended', async () => {
    const wait = { again: { afterSeconds: IMPORT_SETTLES_SECONDS } };
    const projectId = await project();
    const none = await run(projectId, 'failed', 'people');
    await hand(projectId, none, 'handed');
    const load = await run(projectId, 'failed', 'load');
    const importId = await addImport('running');
    await hand(projectId, load, 'handed', importId, 3);
    const many = await run(projectId, 'done', 'load');
    await hand(projectId, many, 'handed', newId(), 1001);

    // Its import is at work: nobody waits for that.
    const { last, runs } = await sweep(1 * HOURS, 0);
    expect(last).toBeUndefined();
    // A commit of 1 row, two of the 1,001, and one that closes that load.
    expect(runs).toBe(4);
    expect(await ledgerStates(none)).toEqual(['refused']);
    expect(new Set(await ledgerStates(many))).toEqual(new Set(['refused']));
    expect(await ledgerStates(load)).toEqual(['handed', 'handed', 'handed']);

    // `records.import.sweep` ended it as expired a moment ago: a slice may still write. Long enough
    // ago for `settleRun`, whose clock is the database's and not the one of the sweep.
    await sql(
      ws,
      `update tenant.imports set status = 'failed', finished_at = now() - interval '50 seconds'
        where tenant_id = $1::uuid`,
    );
    expect((await sweep(4 / 1440)).last).toEqual(wait);
    expect(await ledgerStates(load)).toEqual(['handed', 'handed', 'handed']);
    expect((await sweep(6 / 1440)).last).toBeUndefined();
    expect(await ledgerStates(load)).toEqual(['refused', 'refused', 'refused']);
  });

  it('is waited for while `settleRun` says that a cancelled import may still write', async () => {
    const projectId = await project();
    const id = await run(projectId, 'cancelled', 'load');
    await hand(projectId, id, 'handed', await addImport('cancelled'));
    // The clock of the sweep is ahead of the one `settleRun` asks.
    expect((await sweep(1)).last).toEqual({ again: { afterSeconds: IMPORT_SETTLES_SECONDS } });
    expect(await ledgerStates(id)).toEqual(['handed']);
    await sql(
      ws,
      `update tenant.imports set finished_at = now() - interval '1 hour' where tenant_id = $1::uuid`,
    );
    expect((await sweep(1)).last).toBeUndefined();
    expect(await ledgerStates(id)).toEqual(['refused']);
  });

  it('is settled in the sweep that ends the run', async () => {
    const projectId = await project();
    const id = await run(projectId, 'running', 'people');
    await hand(projectId, id, 'handed');
    await sweep(9);
    expect(await runOf(id)).toMatchObject({ state: 'failed', code: 'stalled' });
    expect(await ledgerStates(id)).toEqual(['refused']);
  });
});

describe('a workspace in the stage `restricted` or `shut`', () => {
  /** Runs `work` in each of the two stages, and pays afterwards. */
  async function unpaid(work: (stage: string) => Promise<void>): Promise<void> {
    try {
      for (const [stage, days] of [
        ['restricted', 15],
        ['shut', 31],
      ] as const) {
        await lateBy(days);
        await work(stage);
      }
    } finally {
      await lateBy(null);
    }
  }
  /** A project with a file, staged rows and an active run. */
  async function staged(state: RunState) {
    const projectId = await project();
    const file = await upload(projectId);
    await stage(projectId);
    return { projectId, file, runId: await run(projectId, state) };
  }

  it.each<[RunState, RunState, string | null]>([
    ['queued', 'failed', 'stalled'],
    ['running', 'failed', 'stalled'],
    ['paused', 'cancelled', null],
  ])(
    'a %s run waits; 30 days after the last activity it ends, and rows and file go',
    async (state, end, code) => {
      await unpaid(async (stage) => {
        const { projectId, file, runId } = await staged(state);
        const before = await rowsOf(projectId);
        for (const days of [5, 29]) await idle(days);
        expect(await runOf(runId), stage).toMatchObject({ state, ended: false, asked: false });
        expect(await rowsOf(projectId), stage).toEqual(before);
        expect(await fileOf(file), stage).toEqual(KEPT);

        await sweep(31);
        expect(await runOf(runId), stage).toEqual({ state: end, code, ended: true, asked: false });
        expect(await rowsOf(projectId), stage).toEqual({ projects: 1, runs: 1 });
        expect(await fileOf(file), stage).toEqual(GONE);
        expect(await sent(runId), stage).toBe(0);
      });
    },
  );

  it('a run somebody asked to end is `cancelled`; one whose import is at work is left', async () => {
    await unpaid(async (stage) => {
      const asked = await run(await project(), 'running');
      await set('runs', asked, 'cancel_requested = true');
      const load = await run(await project(), 'running', 'load');
      const importId = await addImport('running');
      await set('runs', load, 'batch_import_id = $3::uuid', [importId]);
      await sweep(31);
      expect(await runOf(asked), stage).toMatchObject({ state: 'cancelled', code: null });
      expect(await runOf(load), stage).toMatchObject({ state: 'running' });
      await sql(ws, `update tenant.imports set status = 'failed' where tenant_id = $1::uuid`);
      await sweep(31);
      expect(await runOf(load), stage).toMatchObject({ state: 'failed', code: 'stalled' });
    });
  });

  it('what ended runs wrote is settled, and the other parts go on', async () => {
    await unpaid(async (stage_) => {
      const projectId = await project();
      await stage(projectId);
      const id = await run(projectId, 'done', 'load');
      await hand(projectId, id, 'handed');
      await sweep(1);
      expect(await ledgerStates(id), stage_).toEqual(['refused']);
      // The ledger and the staging, each 30 days after.
      await sweep(40);
      expect(await rowsOf(projectId), stage_).toEqual({ projects: 1, runs: 1 });
    });
  });
});

describe('uploads and files', () => {
  it('an upload never completed goes after a day, with its file', async () => {
    const projectId = await project();
    const file = await upload(projectId, 'uploading');
    const complete = await upload(projectId);
    await idle(23 * HOURS);
    await sweep(25 * HOURS);
    expect(await rowsOf(projectId)).toEqual({ projects: 1, sources: 1 });
    expect(await fileOf(file)).toEqual(GONE);
    expect(await fileOf(complete)).toEqual(KEPT);
  });

  it('a file without a source is dropped, not within its first hour', async () => {
    const file = await upload(await project());
    await sql(ws, 'delete from tenant.intake_sources where tenant_id = $1::uuid');
    await idle(0.9 * HOURS);
    expect(await fileOf(file)).toEqual(KEPT);
    await sweep(1.1 * HOURS);
    expect(await fileOf(file)).toEqual(GONE);
  });

  it('a file dropped within its first hour: the bytes go at once, `deleted_at` comes later', async () => {
    const projectId = await project();
    const file = await upload(projectId);
    await remove(projectId);
    await sweep(0);
    expect(await rowsOf(projectId)).toEqual({});
    expect(await fileOf(file)).toEqual(['failed', false, false]);
    // The upload link still works and brings the bytes once more.
    await objectStore()?.write({
      tenantId: ws.tenantId,
      fileId: file,
      contentType: 'text/csv',
      bytes: bytesOf('again'),
    });
    await idle(0.9 * HOURS);
    await sweep(1.1 * HOURS);
    expect(await fileOf(file)).toEqual(GONE);
  });

  it.each([
    ['the status and the bytes', 'before', true],
    ['the bytes and `deleted_at`', 'after', false],
  ] as const)(
    'cut off between %s: the run fails, the next one goes on',
    async (_, fails, bytes) => {
      const projectId = await project();
      const files = [await upload(projectId), await upload(projectId)];
      store.fails = fails;
      await expect(once(31)).rejects.toThrow('intake.sweep: the bytes of 2 files are left');
      for (const file of files) expect(await fileOf(file)).toEqual(['failed', false, bytes]);
      expect(await rowsOf(projectId)).toEqual({ projects: 1 });
      expect(errors.join(' ')).not.toContain('people.csv');
      // A store that is away does not keep the other parts from their work, slice after slice.
      const other = await project();
      await stage(other);
      await expect(once(31, 0)).rejects.toThrow('are left');
      expect(await rowsOf(other)).toEqual({ projects: 1 });
      store.fails = '';
      await sweep(31);
      for (const file of files) expect(await fileOf(file)).toEqual(GONE);
    },
  );

  it('files of another kind are nothing to the sweep, without a source or dropped', async () => {
    const files = [await upload(await project()), await upload(await project())];
    await sql(ws, 'delete from tenant.intake_sources where tenant_id = $1::uuid');
    await sql(
      ws,
      `update tenant.file_objects set kind = 'attachment',
              status = case when id = $2::uuid then 'failed' else status end
        where tenant_id = $1::uuid`,
      [files[1]],
    );
    await idle(1.1 * HOURS);
    expect(await fileOf(files[0] as string)).toEqual(KEPT);
    expect(await fileOf(files[1] as string)).toEqual(['failed', false, true]);
  });

  it('`files.sweep` leaves source files alone', async () => {
    const projectId = await project();
    const files = [await upload(projectId), await upload(projectId, 'uploading')];
    await sql(
      ws,
      `update tenant.file_objects set created_at = now() - interval '40 days',
              status = case when id = $2::uuid then 'failed' else status end
        where tenant_id = $1::uuid`,
      [files[1]],
    );
    await sweepFiles(contextOf('files.sweep', db, undefined));
    expect(await fileOf(files[0] as string)).toEqual(KEPT);
    expect(await fileOf(files[1] as string)).toEqual(['failed', false, true]);
  });
});

describe('staging', () => {
  it('goes 30 days after the last activity; the project, its runs, links and set-up stay', async () => {
    const projectId = await project();
    await setUp(projectId);
    const file = await upload(projectId);
    await stage(projectId);
    const id = await run(projectId, 'done', 'load');
    await hand(projectId, id);
    await set('projects', projectId, 'preview_run_id = $3::uuid', [id]);
    const progress = {
      objects: {
        deals: { cursor: 'p7', since: { at: '2026-12-01T00:00:00Z' }, mark: 'm1', tries: 2 },
        mark: { cursor: 'p1' },
        notes: { cursor: 'p2', since: null },
      },
      refused: ['x'],
    };
    await set('runs', id, 'progress = $3::jsonb', [JSON.stringify(progress)]);
    await idle(29);
    await sweep(30.01);
    expect(await rowsOf(projectId)).toEqual({ projects: 1, runs: 1, links: 1, setup: 1 });
    expect(await fileOf(file)).toEqual(GONE);
    const [left] = await sql(
      ws,
      `select p.preview_run_id, p.state, p.touched_at < now() as untouched, r.progress
         from tenant.intake_projects p join tenant.intake_runs r on r.project_id = p.id
        where p.tenant_id = $1::uuid`,
    );
    expect(left).toEqual({
      preview_run_id: null,
      state: 'open',
      untouched: true,
      progress: {
        objects: {
          deals: { since: { at: '2026-12-01T00:00:00Z' }, mark: 'm1' },
          notes: { since: null },
        },
      },
    });
  });

  it('of a removed project goes at once, from the call of its person to the end', async () => {
    const projectId = await project();
    const file = await upload(projectId);
    await stage(projectId);
    await run(projectId, 'done');
    await setUp(projectId);
    const kept = await project();
    await stage(kept);
    await setUp(kept);
    const { session } = ws.members.admin;
    expect(await call(ws, session, 'intake.projects.remove', { projectId })).toMatchObject({
      status: 200,
    });
    const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    expect(ran.filter((r) => r.job === 'intake.sweep').map((r) => r.outcome)).toEqual(['done']);
    expect(await rowsOf(projectId)).toEqual({});
    expect(await fileOf(file)).toEqual(['failed', false, false]);
    expect(await rowsOf(kept)).toMatchObject({ projects: 1, objects: 1, rows: 2, setup: 1 });
  }, 30_000);

  it('is left while a run is active', async () => {
    const projectId = await project();
    await stage(projectId);
    const id = await run(projectId, 'running');
    await sweep(31);
    expect(await runOf(id)).toMatchObject({ state: 'running' });
    expect(await rowsOf(projectId)).toMatchObject({ objects: 1, rows: 2, keys: 2 });
  });

  it('more rows than one commit holds; somebody comes back in between: no half table is left', async () => {
    const projectId = await project();
    await stage(projectId, SWEEP_ROWS + 10);
    expect(await once(31, 0)).toEqual({ again: { afterSeconds: 0 } });
    // The page of the source first, then as many rows as fit.
    expect(await rowsOf(projectId)).toEqual({ projects: 1, objects: 1, rows: 11, keys: 5 });
    await set('projects', projectId, `touched_at = now() + interval '31 days'`);
    await stage(projectId, 3, 2);
    await sweep(31, 0);
    expect(await rowsOf(projectId)).toMatchObject({ objects: 2, rows: 3, keys: 3 });
    expect(
      await sql(
        ws,
        `select object_no, state, rows from tenant.intake_objects where tenant_id = $1::uuid
          order by object_no`,
      ),
    ).toEqual([
      { object_no: 1, state: 'stale', rows: 0 },
      { object_no: 2, state: 'ready', rows: 3 },
    ]);
    await sweep(62, 0);
    expect(await rowsOf(projectId)).toEqual({ projects: 1 });
  }, 30_000);

  it('of a project somebody touches after it was found due is left', async () => {
    const projectId = await project();
    const file = await upload(projectId);
    await stage(projectId);
    const before = [await rowsOf(projectId), await logged()];
    const handle = getTenantDb(ws.tenantId);
    const read = handle.read.bind(handle);
    let touched = false;
    vi.spyOn(handle, 'read').mockImplementation(async (fn) => {
      const found = await read(fn);
      if (JSON.stringify(found) === JSON.stringify([{ id: projectId }])) {
        touched = true;
        await set('projects', projectId, `touched_at = now() + interval '31 days'`);
      }
      return found;
    });
    expect(await once(31, undefined, handle)).toBeUndefined();
    expect(touched).toBe(true);
    expect([await rowsOf(projectId), await logged()]).toEqual(before);
    expect(await fileOf(file)).toEqual(KEPT);
  });

  it('`marksOf` keeps `since` and `mark` wherever they stand, and nothing else', () => {
    const cases: [JsonObject, JsonObject][] = [
      [{}, {}],
      [{ next: 4, mark: 'a' }, { mark: 'a' }],
      [
        { since: { mark: 'm', cursor: 'c' }, mark: { since: null } },
        { since: { mark: 'm' }, mark: { since: null } },
      ],
      [
        { o: { since: { at: 't', mark: 'm' }, pages: [{ mark: 'x' }] } },
        { o: { since: { at: 't', mark: 'm' } } },
      ],
    ];
    for (const [progress, marks] of cases) expect(marksOf(progress)).toEqual(marks);
  });
});

describe('stale and orphaned staging', () => {
  it('a `stale` table loses its rows, keys and examples of values, at once; the others stay', async () => {
    const projectId = await project();
    await stage(projectId, 2, 1, 'stale');
    await stage(projectId, 3, 2);
    await stage(projectId, 4, 3, 'staging');
    await sweep(0);
    expect(await rowsOf(projectId)).toMatchObject({ objects: 3, rows: 7, keys: 7 });
    expect(
      await sql(
        ws,
        `select rows, bytes::int as bytes, profiles, name from tenant.intake_objects
          where tenant_id = $1::uuid and object_no = 1`,
      ),
    ).toEqual([{ rows: 0, bytes: 0, profiles: [], name: 'People' }]);
  });

  it('`markStagingStale` marks every table of the workspace and clears every preview', async () => {
    const ids = [await project(), await project()];
    for (const id of ids) {
      await stage(id);
      await set('projects', id, 'preview_run_id = $3::uuid', [newId()]);
    }
    await inChange(ws, markStagingStale);
    const marked = `select (select count(*)::int from tenant.intake_projects
                             where tenant_id = $1::uuid and preview_run_id is not null) as previews,
                           (select array_agg(state) from tenant.intake_objects
                             where tenant_id = $1::uuid) as states`;
    expect(await sql(ws, marked)).toEqual([{ previews: 0, states: ['stale', 'stale'] }]);
    await sweep(0);
    for (const id of ids)
      expect(await rowsOf(id)).toEqual({ projects: 1, objects: 1, source_info: 1 });
  });

  it('staging of a project that does not exist goes, each table by itself too', async () => {
    const kept = await project();
    await stage(kept);
    const gone = [newId(), newId(), newId(), newId()] as const;
    for (const id of gone) await stage(id);
    // Of the later ones only one table each is left.
    const only = ['rows', 'keys', 'source_info'] as const;
    for (const [i, table] of only.entries()) {
      for (const other of ['objects', ...only].filter((t) => t !== table)) {
        await sql(
          ws,
          `delete from tenant.intake_${other} where tenant_id = $1::uuid and project_id = $2::uuid`,
          [gone[i + 1]],
        );
      }
    }
    await sweep(0);
    for (const id of gone) expect(await rowsOf(id)).toEqual({});
    expect(await rowsOf(kept)).toMatchObject({ objects: 1, rows: 2, keys: 2, source_info: 1 });
  });
});

describe('the ledger', () => {
  it('stays 30 days after the run finished, of a removed project too; then the project goes', async () => {
    const kept = await project();
    const removed = await project();
    for (const projectId of [kept, removed]) {
      await stage(projectId);
      await hand(projectId, await run(projectId, 'done', 'load'));
      await setUp(projectId);
    }
    await remove(removed);
    const full = { projects: 1, runs: 1, links: 1, writes: 1, setup: 1 };
    await sweep(29);
    expect(await rowsOf(removed)).toEqual(full);
    expect(await rowsOf(kept)).toMatchObject(full);
    await sweep(31);
    expect(await rowsOf(removed)).toEqual({});
    expect(await rowsOf(kept)).toEqual({ projects: 1, runs: 1, links: 1, setup: 1 });
  });

  it('stays while an undo reads it, and 30 days after that ended', async () => {
    const projectId = await project();
    const load = await run(projectId, 'done', 'load');
    await hand(projectId, load);
    const undo = await addRun(ws, { projectId, kind: 'undo', undoesRunId: load, state: 'running' });
    await set('runs', undo, `progress_at = now() + interval '31 days'`);
    await idle(31);
    await set('runs', undo, `state = 'done', finished_at = now() + interval '31 days'`);
    await idle(60);
    await sweep(62);
    expect(await rowsOf(projectId)).toEqual({ projects: 1, runs: 2, links: 1 });
  });

  it('more rows and links than one commit holds go in slices', async () => {
    const projectId = await project();
    await hand(projectId, await run(projectId, 'done', 'load'), 'written', null, SWEEP_ROWS + 1);
    await setUp(projectId);
    await remove(projectId);
    // Two commits for the ledger, two for the project; the set-up goes with the last, not before.
    for (let i = 0; i < 3; i++) await once(31, 0);
    expect(await rowsOf(projectId)).toEqual({ projects: 1, runs: 1, links: 1, setup: 1 });
    expect((await sweep(31, 0)).runs).toBe(1);
    expect(await rowsOf(projectId)).toEqual({});
  }, 30_000);
});

describe('the job', () => {
  it('runs once a day under `core`, on the queue of the bulk work', () => {
    const schedule = registeredSchedules().find((s) => s.name === 'intake.sweep');
    expect(schedule).toMatchObject({
      everySeconds: 86_400,
      job: { name: 'intake.sweep', queue: 'bulk', feature: 'core' },
    });
  });

  it('staging without a project stays when its project is back before the sweep comes to it', async () => {
    const [lost, projectId] = [newId(), await project()];
    await stage(lost);
    // As a restore ends between the read that finds the rows and the change that deletes them.
    const undo = registerPreCommitCheck(async (change) => {
      if (change.action !== 'intake.project.clear_orphans' || change.object.id !== lost) return;
      await set('projects', projectId, 'id = $3::uuid', [lost]);
    });
    try {
      await once(0);
    } finally {
      undo();
    }
    const rows = await sql(
      ws,
      'select 1 from tenant.intake_rows where tenant_id = $1::uuid and project_id = $2::uuid',
      [lost],
    );
    expect(rows).toHaveLength(2);
  });

  it('its audit entries hold numbers only', async () => {
    const projectId = await project();
    await upload(projectId);
    await stage(projectId);
    await stage(newId());
    await run(await project(), 'queued');
    await hand(projectId, await run(projectId, 'done', 'load'));
    const before = new Set((await logOf(ws)).map((l) => JSON.stringify(l)));
    await sweep(31);
    const entries = (await logOf(ws)).filter(
      (l) => l.log === 'audit' && !before.has(JSON.stringify(l)),
    );
    expect(new Set(entries.map((l) => l.name))).toEqual(
      new Set([
        'intake.run.ask',
        'intake.file.bytes_remove',
        'intake.project.clear_staging',
        'intake.project.clear_orphans',
        'intake.run.clear_ledger',
      ]),
    );
    for (const { name, detail } of entries) {
      // The removal of a file's bytes is not the sweep's own entry; it holds the id of the file.
      if (name === 'intake.file.bytes_remove') continue;
      expect(Object.values(detail).map((v) => typeof v)).toEqual(
        Object.values(detail).map(() => 'number'),
      );
    }
    expect(entries.find((l) => l.name === 'intake.project.clear_staging')?.detail).toEqual({
      sources: 1,
      previews: 0,
      progress: 0,
      pages: 1,
      rows: 2,
      keys: 2,
      objects: 1,
    });
  });
});
