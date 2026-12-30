// The job `intake.collect` and `intake.collect.start` (TIMPS1S06a; docs/design/part-40-core.md
// sections 4.3, 4.5 and 5.1): what each answer of a collector makes of the run, who may start and
// go on, what the scanner's verdict makes of a file, and that the job leaves room for the other
// jobs of the workspace. The collectors are made up (`pagesCollector`); the pages they write stand
// in `intake_source_info`, whose key refuses a page that is written twice. That nobody else starts
// a collect is `isolation/intake-cases/collect.ts`.
//
// Slices are cut by `sliceMs: 0` (a page a run) or a clock of the test's own; nothing here waits.
import { commitChange, getTenantDb, TenantBusyError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, scratchQueue, withConn } from '@erp/db/testing';
import { dispatchOnce, type JobContext, jobByName, runJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ObjectStoreModule from '../../src/adapters/object-store.ts';
import type * as ScanModule from '../../src/adapters/scan.ts';
import {
  type CollectAnswer,
  type Collector,
  type CollectSlice,
  collectorOf,
  registerCollector,
  type SourceScan,
  scanSource,
} from '../../src/intake/collect.ts';
import { COLLECT_JOB, type RunKind, type RunState } from '../../src/intake/store.ts';
import { addSource } from '../../src/intake/uploads.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  COLLECT_PAUSE_SECONDS,
  COLLECT_SLICE_MS,
  type IntakeCollectOptions,
  registerIntakeCollectJob,
  runIntakeCollect,
} from '../../src/jobs/intake-collect.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import { DEAL, type Workspace } from '../procedures/support.ts';
import {
  addRun,
  call,
  inChange,
  intakeWorkspace,
  logOf,
  pagesCollector,
  type Reply,
  refusalOf,
  sql,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** What the store and the scanner of a test do otherwise than the local ones. */
const away = vi.hoisted(() => ({
  /** The next calls of `stat` that throw. */
  statFails: 0,
  scanFails: 0,
  pending: false,
  /** What the scanner says of a file it has no verdict on. */
  detail: undefined as string | undefined,
  scans: 0,
  /** Runs while the scanner looks at a file. */
  during: null as (() => Promise<unknown>) | null,
}));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ObjectStoreModule>();
  return {
    ...real,
    objectStore: () => {
      const local = real.objectStore();
      if (!local) return local;
      const stat: typeof local.stat = async (ref) => {
        if (away.statFails > 0) {
          away.statFails--;
          throw new real.ObjectStoreError('store_failed', 'stat failed');
        }
        return local.stat(ref);
      };
      return { ...local, stat };
    },
  };
});
vi.mock('../../src/adapters/scan.ts', async (importOriginal) => {
  const real = await importOriginal<typeof ScanModule>();
  const scanFile: typeof real.scanFile = async (ref, deps) => {
    away.scans++;
    if (away.scanFails > 0) {
      away.scanFails--;
      throw new Error('the scanner is away');
    }
    await away.during?.();
    if (!away.pending) return real.scanFile(ref, deps);
    return { verdict: 'pending', ...(away.detail ? { detail: away.detail } : {}) };
  };
  return { ...real, scanFile };
});
const { objectStore, ObjectStoreError } = await import('../../src/adapters/object-store.ts');
const { EICAR_TEST_STRING } = await import('../../src/adapters/scan.ts');

const ACTOR = { userId: null, staffId: null, requestId: 'collect-job-test' };
const PAGES = ['one', 'two', 'three', 'four'];
/** The options the job is registered with. */
const options: IntakeCollectOptions = {};
let ws: Workspace;
const unregister: (() => void)[] = [];

beforeAll(async () => {
  useLocalStore();
  ws = await intakeWorkspace(['records.csv']);
  // Every test has a project of its own.
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
  resetJobs();
  registerIntakeCollectJob(options);
  registerServerJobs();
}, 120_000);
beforeEach(async () => {
  // The events of runs that a test before worked on by hand.
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
  );
  for (const undo of unregister.splice(0)) undo();
  Object.assign(away, { statFails: 0, scanFails: 0, pending: false, detail: undefined, scans: 0 });
  Object.assign(options, { sliceMs: 0, clock: undefined });
});
afterAll(async () => {
  for (const undo of unregister.splice(0)) undo();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    for (const table of ['failures', 'due']) {
      await c.query(`delete from jobs.${table} where tenant_id = $1::uuid`, [ws.tenantId]);
    }
  });
  resetJobs();
  vi.unstubAllEnvs();
}, 30_000);

const use = (collector: Collector, kind: 'files' | 'connector' = 'files') => {
  unregister.push(registerCollector(kind, collector));
};
/** Reads `PAGES`; `before` says what happens before a page. Answers the slices it was called for. */
function readPages(before?: (n: number, slice: CollectSlice) => unknown): CollectSlice[] {
  const slices: CollectSlice[] = [];
  const read = pagesCollector({
    pages: PAGES,
    before,
    write: (tx, page, n, { run }) =>
      tx.query(
        `insert into tenant.intake_source_info (tenant_id, project_id, kind, seq, items, run_id)
         values ($1::uuid, $2::uuid, 'fields', $3::int, jsonb_build_array($4::text), $5::uuid)`,
        [tx.tenantId, run.projectId, n, page, run.id],
      ),
  });
  use((slice) => {
    slices.push(slice);
    return read(slice);
  });
  return slices;
}
/** The pages the project holds, in their order. */
const pagesOf = async (projectId: string) =>
  (
    await sql<{ page: string }>(
      ws,
      `select items->>0 as page from tenant.intake_source_info
        where tenant_id = $1::uuid and project_id = $2::uuid order by seq`,
      [projectId],
    )
  ).map((r) => r.page);

const me = () => ws.members.admin;
const as = (path: string, input: unknown, who = me()) =>
  call(ws, who.session, `intake.${path}`, input);
const ok = (reply: Reply): Reply['data'] => {
  expect(reply.status, JSON.stringify(reply.data)).toBe(200);
  return reply.data;
};
/** A project; with a file that is uploaded, unless `files` says otherwise. */
async function project(files: (string | Uint8Array)[] = ['Id\n1\n'], who = me()): Promise<string> {
  const { projectId } = ok(await as('projects.create', { name: 'Move' }, who));
  for (const [n, file] of files.entries()) {
    await addSource(getTenantDb(ws.tenantId), ACTOR, {
      projectId,
      name: `${n}.csv`,
      bytes: typeof file === 'string' ? bytesOf(file) : file,
      limits: {},
    });
  }
  return projectId;
}
const start = async (projectId: string, who = me()): Promise<string> =>
  ok(await as('collect.start', { projectId }, who)).runId;
const cancel = async (projectId: string, runId: string) =>
  ok(await as('runs.cancel', { projectId, runId }));

/** Runs the workspace's jobs; the outcomes of the runs of `intake.collect`. */
const runAll = async (): Promise<string[]> =>
  (await runJobsUntilIdle({ tenantIds: [ws.tenantId] }))
    .filter((r) => r.job === COLLECT_JOB)
    .map((r) => r.outcome);
/** A context for one direct run of the handler, outside the queue. */
function contextOf(runId: unknown, more: Partial<JobContext> = {}): JobContext {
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
    event: {
      id,
      topic: `job.${COLLECT_JOB}`,
      payload: { runId } as { runId: string },
      createdAt: new Date(),
    },
    idempotencyKey: `${COLLECT_JOB}:${id}`,
    commit: (change) => commitChange(db, change),
    ...more,
  };
}

interface RunRow {
  state: RunState;
  error: string | null;
  progress: { next?: number };
  asked: boolean;
  started: boolean;
  moved: boolean;
  finished: boolean;
}
const stateOf = async (runId: string): Promise<RunRow | undefined> =>
  (
    await sql<RunRow>(
      ws,
      `select state, error_code as error, progress, cancel_requested as asked,
              started_at is not null as started, progress_at is not null as moved,
              finished_at is not null as finished
         from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    )
  )[0];
const NEW: RunRow = {
  state: 'queued',
  error: null,
  progress: {},
  asked: false,
  started: false,
  moved: false,
  finished: false,
};
const AT_WORK = { ...NEW, state: 'running', started: true, moved: true } as const;
const ENDED = { ...AT_WORK, finished: true } as const;
const setProject = (projectId: string, set: string) =>
  sql(ws, `update tenant.intake_projects set ${set} where tenant_id = $1::uuid and id = $2::uuid`, [
    projectId,
  ]);

describe('intake.collect', () => {
  it('is on bulk, of the feature intake.core, in slices well under the limit of a run', () => {
    expect(jobByName(COLLECT_JOB)).toMatchObject({ queue: 'bulk', feature: 'intake.core' });
    expect(COLLECT_SLICE_MS).toBe(12_000);
  });

  it('`again` runs the next slice until `done` ends the run: every page once, in order', async () => {
    const slices = readPages();
    const projectId = await project();
    const runId = await start(projectId);
    expect(await stateOf(runId)).toEqual(NEW);
    expect(await runAll()).toEqual(['again', 'again', 'again', 'done']);
    expect(await pagesOf(projectId)).toEqual(PAGES);
    expect(await stateOf(runId)).toEqual({ ...ENDED, state: 'done', progress: { next: 4 } });
    expect(slices.map((s) => s.progress)).toEqual([{}, { next: 1 }, { next: 2 }, { next: 3 }]);
    expect(slices[0]).toMatchObject({
      run: { id: runId, state: 'running' },
      project: { id: projectId, ownerUserId: me().userId },
      cursor: {},
    });
    const names = (await logOf(ws, runId)).filter((l) => l.log === 'audit').map((l) => l.name);
    const page = ['intake.run.page', 'intake.run.progress'];
    expect(names).toEqual([
      'intake.collect.start',
      'intake.run.take_up',
      ...[...page, ...page, ...page],
      'intake.run.page',
      'intake.run.end',
    ]);
  });

  it('hands its clock and slice to the collector, by default 12 seconds of the real one', async () => {
    const slices = readPages();
    let t = 0;
    // The clock is read at the start of a slice and after each page: two pages a slice.
    Object.assign(options, { sliceMs: 2, clock: () => t++ });
    await start(await project());
    expect(await runAll()).toEqual(['again', 'done']);
    Object.assign(options, { sliceMs: undefined, clock: undefined });
    await start(await project());
    expect(await runAll()).toEqual(['done']);
    expect(slices[2]).toMatchObject({ sliceMs: COLLECT_SLICE_MS, clock: Date.now });
  });

  it('`again` with seconds waits in the queue, `stopped` fails the run with the code', async () => {
    readPages((n) => (n === 1 ? { state: 'again', afterSeconds: 77 } : undefined));
    const waiting = await start(await project());
    expect(await runIntakeCollect(contextOf(waiting), options)).toEqual({
      again: { afterSeconds: 0 },
    });
    expect(await runIntakeCollect(contextOf(waiting), options)).toEqual({
      again: { afterSeconds: 77 },
    });
    expect(await stateOf(waiting)).toEqual({ ...AT_WORK, progress: { next: 1 } });

    readPages((n) => (n === 2 ? { state: 'stopped', code: 'other_account' } : undefined));
    const stopped = await start(await project());
    await runAll();
    expect(await stateOf(stopped)).toEqual({
      ...ENDED,
      state: 'failed',
      error: 'other_account',
      progress: { next: 2 },
    });
  });

  it('`paused` ends the job, and `collect.start` goes on with the same run where it stood', async () => {
    let signedOut = true;
    readPages((n) => (n === 2 && signedOut ? { state: 'paused', code: 'sign_in' } : undefined));
    const projectId = await project();
    const runId = await start(projectId);
    expect(await runAll()).toEqual(['again', 'again', 'done']);
    const paused = { ...AT_WORK, state: 'paused', error: 'sign_in', progress: { next: 2 } };
    expect(await stateOf(runId)).toEqual(paused);
    expect(await runAll(), 'nothing resumes it by itself').toEqual([]);
    signedOut = false;
    // Paused for longer than a run may stand still (design 5.4): going on, it counts from now.
    await sql(
      ws,
      `update tenant.intake_runs set progress_at = now() - interval '20 days'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    expect(await start(projectId)).toBe(runId);
    expect(await stateOf(runId)).toEqual({ ...paused, state: 'queued', error: null });
    const [stood] = await sql<{ fresh: boolean }>(
      ws,
      `select progress_at > now() - interval '1 hour' as fresh from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    expect(stood?.fresh).toBe(true);
    expect(await runAll()).toEqual(['again', 'done']);
    expect(await pagesOf(projectId)).toEqual(PAGES);
    expect(await stateOf(runId)).toMatchObject({ state: 'done', error: null });
  });

  it('a slice that breaks off between two saves goes on from the last one, without a repeat', async () => {
    let breaks = 1;
    // Two pages a slice, so that it breaks after a save of its own.
    let t = 0;
    Object.assign(options, { sliceMs: 2, clock: () => t++ });
    const slices = readPages((n) => {
      if (n === 1 && breaks-- > 0) throw new Error('killed');
    });
    const projectId = await project();
    const runId = await start(projectId);
    expect(await runAll()).toEqual(['failed', 'again', 'done']);
    expect(slices.map((s) => s.progress)).toEqual([{}, { next: 1 }, { next: 3 }]);
    expect(await pagesOf(projectId)).toEqual(PAGES);
    expect(await stateOf(runId)).toMatchObject({ state: 'done', error: null });
  });

  it('an error on every attempt fails the run with `internal`; a busy workspace does not', async () => {
    readPages((n) => {
      if (n === 1) throw new Error('no reader for this');
    });
    const runId = await start(await project());
    expect(await runAll()).toEqual(['again', ...Array(5).fill('failed')]);
    const failed = { ...ENDED, state: 'failed', error: 'internal', progress: { next: 1 } };
    expect(await stateOf(runId)).toEqual(failed);

    readPages(() => {
      throw new TenantBusyError(3);
    });
    const busy = await start(await project());
    await expect(
      runIntakeCollect(contextOf(busy, { lastAttempt: true }), options),
    ).rejects.toBeInstanceOf(TenantBusyError);
    expect(await stateOf(busy)).toEqual(AT_WORK);
  });

  it('a slice the runner cut off writes nothing more', async () => {
    const cut = new AbortController();
    readPages((n) => {
      if (n === 0) cut.abort();
    });
    const projectId = await project();
    const runId = await start(projectId);
    const ctx = contextOf(runId, { signal: cut.signal });
    await expect(runIntakeCollect(ctx, options)).rejects.toThrow('cut off');
    expect(await stateOf(runId)).toEqual(AT_WORK);
    expect(await pagesOf(projectId)).toEqual([]);
  });

  it('a member who left: `no_access` at the next slice', async () => {
    const leaving = ws.members.sales;
    const slices = readPages((n) =>
      n !== 1
        ? undefined
        : withConn('migrator', 'platform', (c) =>
            c.query(
              'delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
              [ws.tenantId, leaving.userId],
            ),
          ).then(() => undefined),
    );
    const projectId = await project(undefined, leaving);
    const runId = await start(projectId, leaving);
    expect(await runAll()).toEqual(['again', 'again', 'done']);
    expect(slices).toHaveLength(2);
    expect(await stateOf(runId)).toMatchObject({ state: 'failed', error: 'no_access' });
    expect(await pagesOf(projectId)).toEqual(PAGES.slice(0, 2));
  });

  it('a kind of source without a collector: `source_not_available`, until one is registered', async () => {
    const slices = readPages();
    const projectId = await project([]);
    await setProject(projectId, `source_kind = 'connector'`);
    // The job brings one for connected projects: taken out here, and put back after the test.
    expect(collectorOf('connector')).toBeDefined();
    use(undefined as unknown as Collector, 'connector');
    expect(collectorOf('connector')).toBeUndefined();
    const refused = await start(projectId);
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(refused)).toEqual({
      ...NEW,
      state: 'failed',
      error: 'source_not_available',
      moved: true,
      finished: true,
    });
    expect(slices).toEqual([]);

    const files = collectorOf('files') as Collector;
    const other: Collector = async () => ({ state: 'done' });
    const takeOut = registerCollector('connector', files);
    const back = registerCollector('connector', other);
    expect(collectorOf('connector')).toBe(other);
    back();
    expect(collectorOf('connector')).toBe(files);
    const runId = await start(projectId);
    await runAll();
    takeOut();
    expect(collectorOf('connector')).toBeUndefined();
    expect(await stateOf(runId)).toMatchObject({ state: 'done' });
    expect(await pagesOf(projectId)).toEqual(PAGES);
  });

  it('a workspace that cannot write: `again` after 900 s with nothing written', async () => {
    const slices = readPages();
    const projectId = await project();
    const runId = await start(projectId);
    const everything = async () => [await stateOf(runId), await logOf(ws, projectId)];
    const before = await everything();
    try {
      for (const days of [15, 31]) {
        await lateBy(days);
        expect(await runIntakeCollect(contextOf(runId), options)).toEqual({
          again: { afterSeconds: COLLECT_PAUSE_SECONDS },
        });
        expect(await everything()).toEqual(before);
      }
    } finally {
      await lateBy(null);
    }
    expect(COLLECT_PAUSE_SECONDS).toBe(900);
    expect(slices).toEqual([]);
    await runAll();
    expect(await stateOf(runId)).toMatchObject({ state: 'done' });
  });

  it('a workspace that is closed waits too: the run does not end as `no_access`', async () => {
    const slices = readPages();
    const runId = await start(await project());
    const status = (to: string) =>
      withConn('migrator', 'platform', (c) =>
        c.query('update platform.tenants set status = $2 where id = $1::uuid', [ws.tenantId, to]),
      );
    try {
      await status('closed');
      expect(await runIntakeCollect(contextOf(runId), options)).toEqual({
        again: { afterSeconds: COLLECT_PAUSE_SECONDS },
      });
    } finally {
      await status('active');
    }
    expect(await stateOf(runId)).toEqual(NEW);
    expect(slices).toEqual([]);
    await runAll();
  });

  it('an event that names no waiting run of this kind does nothing', async () => {
    const slices = readPages();
    const projectId = await project();
    const other = await addRun(ws, { projectId, kind: 'load' });
    for (const id of [undefined, null, 7, 'x', newId(), projectId, other]) {
      expect(await runIntakeCollect(contextOf(id), options), String(id)).toBeUndefined();
    }
    const paused = await addRun(ws, {
      projectId: await project(),
      kind: 'collect',
      state: 'paused',
    });
    expect(await runIntakeCollect(contextOf(paused), options)).toBeUndefined();
    expect((await stateOf(paused))?.state).toBe('paused');
    expect((await stateOf(other))?.state).toBe('queued');
    expect(slices).toEqual([]);
  });
});

/** The workspace's payment is `days` late: `restricted` after 14, `shut` after 30; null: paid. */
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

describe('a cancel wins', () => {
  it('while queued, and while paused: no slice runs any more', async () => {
    const slices = readPages(() => ({ state: 'paused', code: 'sign_in' }));
    const projectId = await project();
    const queued = await start(projectId);
    expect(await cancel(projectId, queued)).toMatchObject({ state: 'queued' });
    expect(await runAll()).toEqual(['done', 'done']);
    expect(slices).toEqual([]);
    const cancelled = { ...NEW, state: 'cancelled', asked: true, moved: true, finished: true };
    expect(await stateOf(queued)).toEqual(cancelled);

    const paused = await start(projectId);
    await runAll();
    expect(await cancel(projectId, paused)).toMatchObject({ state: 'cancelled' });
    expect(await runAll()).toEqual([]);
    expect(await start(projectId), 'a new run').not.toBe(paused);
    expect(slices).toHaveLength(1);
    await runAll();
  });

  it.each<[string, CollectAnswer | Error, string[]]>([
    ['again', { state: 'again', afterSeconds: 600 }, ['again', 'done']],
    ['done', { state: 'done' }, ['done', 'done']],
    ['paused', { state: 'paused', code: 'sign_in' }, ['done', 'done']],
    ['stopped', { state: 'stopped', code: 'other_account' }, ['done', 'done']],
    ['an error', new Error('broken'), ['failed']],
  ])('in the middle of a slice that ends with %s', async (_what, answer, outcomes) => {
    const projectId = await project();
    let runId = '';
    const slices = readPages(async (n) => {
      if (n === 0) return undefined;
      expect(await cancel(projectId, runId)).toMatchObject({ state: 'running' });
      if (answer instanceof Error) throw answer;
      return answer;
    });
    let t = 0;
    Object.assign(options, { sliceMs: 9, clock: () => t++ });
    runId = await start(projectId);
    const ran = await runAll();
    expect(ran.slice(0, outcomes.length)).toEqual(outcomes);
    expect(slices).toHaveLength(1);
    expect(await stateOf(runId)).toEqual({
      ...ENDED,
      state: 'cancelled',
      asked: true,
      progress: { next: 1 },
    });
    expect(await pagesOf(projectId), 'what it wrote stays').toEqual(['one']);
  });

  it('also against the error of a last attempt, and a run that has ended meanwhile stays so', async () => {
    const projectId = await project();
    let runId = '';
    readPages(async () => {
      await cancel(projectId, runId);
      throw new Error('broken');
    });
    runId = await start(projectId);
    const last = contextOf(runId, { lastAttempt: true });
    await expect(runIntakeCollect(last, options)).rejects.toThrow('broken');
    expect(await stateOf(runId)).toEqual({ ...ENDED, state: 'cancelled', asked: true });

    for (const answer of [undefined, { state: 'done' }, new Error('broken')]) {
      readPages(async () => {
        await sql(
          ws,
          `update tenant.intake_runs set state = 'failed', error_code = 'stalled',
              finished_at = now() where tenant_id = $1::uuid and id = $2::uuid`,
          [runId],
        );
        if (answer instanceof Error) throw answer;
        return answer;
      });
      runId = await start(projectId);
      const run = runIntakeCollect(contextOf(runId, { lastAttempt: true }), options);
      if (answer instanceof Error) await expect(run).rejects.toThrow('broken');
      else expect(await run).toBeUndefined();
      expect(await stateOf(runId)).toMatchObject({ state: 'failed', error: 'stalled' });
    }
    expect(await pagesOf(projectId)).toEqual([]);
    await runAll();
  });
});

describe('intake.collect.start', () => {
  const refused = async (projectId: string) => refusalOf(await as('collect.start', { projectId }));

  it('refuses while a run is active, but goes on with a paused collect', async () => {
    const projectId = await project();
    for (const [kind, state] of [
      ['collect', 'queued'],
      ['collect', 'running'],
      ['load', 'queued'],
      ['load', 'paused'],
    ] satisfies [RunKind, RunState][]) {
      const runId = await addRun(ws, { projectId, kind, state });
      expect(await refused(projectId), `${kind} ${state}`).toBe('CONFLICT run_active');
      expect((await stateOf(runId))?.state).toBe(state);
      await sql(
        ws,
        `update tenant.intake_runs set state = 'done' where tenant_id = $1::uuid and id = $2::uuid`,
        [runId],
      );
    }
    const both = await Promise.all([refused(projectId), refused(projectId)]);
    expect(both.sort()).toEqual(['CONFLICT run_active', 'answered']);
    await runAll();
  });

  it('refuses a project that is not open, also one with a paused run', async () => {
    for (const state of ['closed', 'removing']) {
      const projectId = await project();
      await setProject(projectId, `state = '${state}'`);
      expect(await refused(projectId)).toBe(`CONFLICT project_${state}`);
      const runId = await addRun(ws, { projectId, kind: 'collect', state: 'paused' });
      expect(await refused(projectId)).toBe(`CONFLICT project_${state}`);
      expect((await stateOf(runId))?.state).toBe('paused');
    }
  });

  it('refuses a project of files without one that waits to be read', async () => {
    expect(await refused(await project([]))).toBe('CONFLICT nothing_to_collect');
    const projectId = await project();
    for (const state of ['uploading', 'staged', 'failed']) {
      await sql(
        ws,
        `update tenant.intake_sources set state = $3 where tenant_id = $1::uuid
            and project_id = $2::uuid`,
        [projectId, state],
      );
      expect(await refused(projectId), state).toBe('CONFLICT nothing_to_collect');
    }
  });

  it('a new run clears the preview and what the model was still to be asked; the plan stays', async () => {
    const projectId = await project();
    await setProject(
      projectId,
      `preview_run_id = id, plan_to_ask = '["people"]', plan = '{"objects":[]}', version = 3`,
    );
    const runId = await start(projectId);
    const [row] = await sql(
      ws,
      `select preview_run_id, plan_to_ask, plan, version from tenant.intake_projects
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId],
    );
    expect(row).toEqual({
      preview_run_id: null,
      plan_to_ask: [],
      plan: { objects: [] },
      version: 3,
    });
    expect((await logOf(ws, runId)).map((l) => [l.log, l.name, l.object, l.detail])).toEqual([
      [
        'audit',
        'intake.collect.start',
        `intake_project ${projectId}`,
        { projectId, runId, resumed: false },
      ],
      ['event', 'intake.run.changed', null, { projectId, runId, state: 'queued' }],
      ['event', `job.${COLLECT_JOB}`, null, { runId }],
    ]);
    await runAll();
  });
});

describe('scanSource', () => {
  interface FileState {
    source: string;
    error: string | null;
    file: string;
    asked: boolean;
  }
  /** The files of a project, in the order they came. */
  const files = (projectId: string) =>
    sql<FileState & { id: string; fileId: string }>(
      ws,
      `select s.id::text as id, s.file_id::text as "fileId", s.state as source,
              s.error_code as error, f.status as file, s.asked_scan_at is not null as asked
         from tenant.intake_sources s join tenant.file_objects f on f.id = s.file_id
        where s.tenant_id = $1::uuid and s.project_id = $2::uuid order by s.created_at, s.id`,
      [projectId],
    );
  const statesOf = async (projectId: string) =>
    (await files(projectId)).map(({ id: _, fileId: __, ...state }) => state);
  const bytesOfFile = (fileId: string) =>
    objectStore()?.read({ tenantId: ws.tenantId, fileId }) ?? null;
  /** Asks for each uploaded file in turn, as the collector for files will; notes the verdicts. */
  function askEach(): SourceScan[] {
    const verdicts: SourceScan[] = [];
    use(async ({ ctx, project: { id: projectId } }) => {
      for (const file of await files(projectId)) {
        if (file.source !== 'uploaded') continue;
        const verdict = await scanSource(ctx, { ...file, projectId });
        verdicts.push(verdict);
        if (verdict.state === 'pending') return { ...verdict, state: 'again' };
      }
      return { state: 'done' };
    });
    return verdicts;
  }
  const UPLOADED = { source: 'uploaded', error: null, file: 'scanning', asked: false };
  const CLEAN = { ...UPLOADED, file: 'clean' };

  it('clean, infected and gone: each file by its own, and the run goes on with the others', async () => {
    const verdicts = askEach();
    const projectId = await project(['a', `b${EICAR_TEST_STRING}`, 'c', 'd']);
    const [, infected, gone] = await files(projectId);
    await objectStore()?.remove({ tenantId: ws.tenantId, fileId: String(gone?.fileId) });
    const runId = await start(projectId);
    expect(await runAll()).toEqual(['done']);
    expect(verdicts).toEqual([
      { state: 'clean' },
      { state: 'failed', code: 'infected' },
      { state: 'failed', code: 'file_gone' },
      { state: 'clean' },
    ]);
    expect(await statesOf(projectId)).toEqual([
      CLEAN,
      { source: 'failed', error: 'infected', file: 'infected', asked: false },
      { source: 'failed', error: 'file_gone', file: 'failed', asked: false },
      CLEAN,
    ]);
    expect(await bytesOfFile(String(infected?.fileId))).toBeNull();
    expect(await stateOf(runId)).toMatchObject({ state: 'done', error: null });
    expect((await logOf(ws, String(infected?.id))).at(-1)).toEqual({
      log: 'audit',
      name: 'intake.file.fail',
      object: `intake_source ${infected?.id}`,
      detail: { projectId, sourceId: infected?.id, fileId: infected?.fileId, reason: 'infected' },
    });
    // The two clean ones are not scanned again; one whose bytes went since is noticed.
    const { scans } = away;
    const [first] = await files(projectId);
    await objectStore()?.remove({ tenantId: ws.tenantId, fileId: String(first?.fileId) });
    await start(projectId);
    await runAll();
    expect(verdicts.slice(4)).toEqual([{ state: 'failed', code: 'file_gone' }, { state: 'clean' }]);
    expect(away.scans).toBe(scans);
  });

  it('pending: asked again after a growing wait, and given up after 24 hours', async () => {
    const verdicts = askEach();
    away.pending = true;
    const projectId = await project(['a', 'b']);
    const runId = await start(projectId);
    const [file] = await files(projectId);
    const askedAgo = (seconds: number) =>
      sql(
        ws,
        `update tenant.intake_sources set asked_scan_at = now() - make_interval(secs => $3)
          where tenant_id = $1::uuid and id = $2::uuid`,
        [file?.id, seconds],
      );
    const slice = () => runIntakeCollect(contextOf(runId), options);
    expect(await slice()).toEqual({ again: { afterSeconds: 5 } });
    expect(await statesOf(projectId)).toEqual([{ ...UPLOADED, asked: true }, UPLOADED]);
    for (const [seconds, wait] of [
      [6, 15],
      [30, 60],
      [86_000, 300],
    ] as const) {
      await askedAgo(seconds);
      expect(await slice(), `${seconds} s`).toEqual({ again: { afterSeconds: wait } });
    }
    await askedAgo(86_400);
    // The next file is asked for in the same slice, with 24 hours of its own.
    expect(await slice()).toEqual({ again: { afterSeconds: 5 } });
    expect(verdicts.slice(-2)).toEqual([
      { state: 'failed', code: 'scan_failed' },
      { state: 'pending', afterSeconds: 5 },
    ]);
    expect(await statesOf(projectId)).toEqual([
      { source: 'failed', error: 'scan_failed', file: 'failed', asked: true },
      { ...UPLOADED, asked: true },
    ]);
    expect(await bytesOfFile(String(file?.fileId))).toBeNull();
    away.pending = false;
    expect(await slice()).toBeUndefined();
    expect(await statesOf(projectId)).toMatchObject([{}, { file: 'clean' }]);
  });

  it('a file the scanner can never judge fails at once; any other pending answer waits', async () => {
    const verdicts = askEach();
    away.pending = true;
    away.detail = 'UNSUPPORTED';
    const projectId = await project();
    const runId = await start(projectId);
    expect(await runAll()).toEqual(['done']);
    expect(verdicts).toEqual([{ state: 'failed', code: 'scan_failed' }]);
    expect(await statesOf(projectId)).toEqual([
      { source: 'failed', error: 'scan_failed', file: 'failed', asked: false },
    ]);
    const [file] = await files(projectId);
    expect(await bytesOfFile(String(file?.fileId))).toBeNull();
    expect(await stateOf(runId)).toMatchObject({ state: 'done' });

    away.detail = 'ACCESS_DENIED';
    const waits = await start(await project());
    expect(await runIntakeCollect(contextOf(waits), options)).toEqual({
      again: { afterSeconds: 5 },
    });
  });

  it('a store or a scanner that throws fails nothing: the job tries again', async () => {
    const verdicts = askEach();
    const projectId = await project();
    away.statFails = 1;
    away.scanFails = 1;
    const runId = await start(projectId);
    expect(await runAll()).toEqual(['failed', 'failed', 'done']);
    expect(verdicts).toEqual([{ state: 'clean' }]);
    expect(await stateOf(runId)).toMatchObject({ state: 'done', error: null });
    away.statFails = 1;
    const [file] = await files(projectId);
    await expect(
      scanSource(contextOf(runId), {
        id: String(file?.id),
        projectId,
        fileId: String(file?.fileId),
      }),
    ).rejects.toBeInstanceOf(ObjectStoreError);
    expect(await statesOf(projectId)).toEqual([CLEAN]);
  });

  it('never calls a dropped file clean, nor answers for a file of another project', async () => {
    const projectId = await project(['a']);
    const [file] = await files(projectId);
    const source = { id: String(file?.id), projectId, fileId: String(file?.fileId) };
    await expect(
      scanSource(contextOf(null), { ...source, projectId: await project([]) }),
    ).rejects.toThrow();
    await inChange(ws, (tx) =>
      tx.query(
        `update tenant.file_objects set status = 'failed'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, source.fileId],
      ),
    );
    expect(await scanSource(contextOf(null), source)).toEqual({
      state: 'failed',
      code: 'file_gone',
    });
    expect(away.scans).toBe(0);
  });

  it('nor one that is dropped while the scanner looks at it, nor a file of another kind', async () => {
    const projectId = await project(['a', 'b']);
    const [dropped, other] = (await files(projectId)).map((file) => ({
      id: String(file.id),
      projectId,
      fileId: String(file.fileId),
    }));
    if (!dropped || !other) throw new Error('two files');
    const setFile = (fileId: string, column: 'status' | 'kind', value: string) =>
      sql(
        ws,
        `update tenant.file_objects set ${column} = $3
          where tenant_id = $1::uuid and id = $2::uuid`,
        [fileId, value],
      );
    away.during = () => setFile(dropped.fileId, 'status', 'failed');
    try {
      await expect(scanSource(contextOf(null), dropped)).rejects.toBeInstanceOf(NotFoundError);
    } finally {
      away.during = null;
    }
    expect((await statesOf(projectId))[0]).toMatchObject({ source: 'uploaded', file: 'failed' });

    await setFile(other.fileId, 'kind', 'attachment');
    const { scans } = away;
    expect(await scanSource(contextOf(null), other)).toEqual({
      state: 'failed',
      code: 'file_gone',
    });
    expect(away.scans).toBe(scans);
    // The file of the other kind is not the import's to drop.
    const [file] = await sql(
      ws,
      `select kind, status from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
      [other.fileId],
    );
    expect(file).toEqual({ kind: 'attachment', status: 'scanning' });
  });
});

// The queue is driven as a worker does it, not by `runJobsUntilIdle`: that one dispatches new
// events only when nothing is ready, so an import would come last whatever the queue does.
// `fetch` of `@erp/db/queue` is the query of the worker's own loops, one job of a workspace at a time.
describe('room for the other jobs of the workspace', () => {
  it('an import queued while a collect of many slices runs ends before the next slice', async () => {
    const scratch = await scratchQueue({ retryDelay: 0 });
    try {
      const { queue } = scratch;
      const dispatch = () => dispatchOnce(queue, { tenantIds: [ws.tenantId], workerIds: [] });
      const imports: string[] = [];
      const startImport = async (name: string) => {
        const reply = await call(ws, me().session, 'records.importStart', {
          typeId: DEAL,
          mode: 'create',
          csv: `name,stage\r\n${name},lead\r\n`,
        });
        imports.push(ok(reply).importId);
      };
      const statusOf = async (importId?: string) =>
        (
          await sql<{ status: string }>(
            ws,
            'select status from tenant.imports where tenant_id = $1::uuid and id = $2::uuid',
            [importId],
          )
        )[0]?.status;
      const order: string[] = [];
      /** The next job the queue gives, and the collect's state once it ran. */
      const next = async (): Promise<boolean> => {
        await dispatch();
        const [job] = await queue.fetch('bulk');
        if (!job) return false;
        const { job: name } = job.data as { job: string };
        const outcome = await runJob(job, { queue });
        if (name === COLLECT_JOB || name === 'records.import') {
          order.push(`${name} ${outcome}, collect ${(await stateOf(runId))?.state}`);
        }
        return true;
      };
      readPages(async (n) => {
        if (n !== 1) return;
        // Queued in the middle of the second slice, and brought to the queue by another loop.
        await startImport('During a slice');
        await dispatch();
      });
      const projectId = await project();
      const runId = await start(projectId);
      while (order.length < 3 && (await next()));
      expect(await statusOf(imports[0])).toBe('done');
      expect(await pagesOf(projectId), 'the collect is half way').toEqual(['one', 'two']);
      // Queued when the next slice waits already: that one slice is all it waits for.
      await startImport('Between two slices');
      while (await next());
      const slice = `${COLLECT_JOB} again, collect running`;
      const imported = 'records.import done, collect running';
      expect(order).toEqual([
        slice,
        slice,
        imported,
        slice,
        imported,
        `${COLLECT_JOB} done, collect done`,
      ]);
      expect(await statusOf(imports[1])).toBe('done');
      expect(await pagesOf(projectId)).toEqual(PAGES);
    } finally {
      await scratch.drop();
    }
  });
});
