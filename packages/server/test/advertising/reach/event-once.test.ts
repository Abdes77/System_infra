// One run per event and workflow, whatever is killed or delivered twice (docs/design/part-41.md,
// Q41.2006; step TADVS05A). The job `workflows.event-trigger` is stopped at each point of its way:
//   (a) before its commit: after the match, with nothing written yet;
//   (b) inside the commit, after `startRun` wrote the run: by an error, and by the loss of the
//       database connection, as a killed process loses it;
//   (c) after the commit, before the queue heard of it;
// and the same job runs twice at the same moment on two connections. Each time: one run, one audit
// row, one event, one run counted in the month. Crashes are injected here only, by module mocks of
// the engine's own files (as in ../../workflows/exactly-once.test.ts).
import { type Change, commitChange, getTenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue, QueueJob } from '@erp/db/queue';
import { withConn } from '@erp/db/testing';
import { type JobContext, jobByName, runJob } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/jobs/index.ts';
import { WORKFLOWS_EVENT_TRIGGER_JOB } from '../../../src/jobs/workflows-event-trigger.ts';
import { setEventTriggerRuntime, setStepRuntime } from '../../../src/workflows/testing.ts';
import {
  dropSmallTenants,
  eventWorkflow,
  patchedRuntime,
  type Row,
  smallTenant,
  startRows,
  writeEventOf,
  written,
} from './starts.ts';

const faults = vi.hoisted(() => ({
  /** Called after the job's match, outside any transaction. */
  afterMatch: null as (() => Promise<void>) | null,
  /** Called after each `startRun` that wrote a run, inside the job's transaction. */
  afterStart: null as ((tx: unknown) => Promise<void>) | null,
}));

vi.mock('../../../src/workflows/triggers.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/workflows/triggers.ts')>();
  const eventTriggersOf: typeof real.eventTriggersOf = async (tenantId, topic) => {
    const found = await real.eventTriggersOf(tenantId, topic);
    await faults.afterMatch?.();
    return found;
  };
  return { ...real, eventTriggersOf };
});

vi.mock('../../../src/workflows/runs.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/workflows/runs.ts')>();
  const startRun: typeof real.startRun = async (db, tx, s, options) => {
    const result = await real.startRun(db, tx, s, options);
    if ('runId' in result) await faults.afterStart?.(tx);
    return result;
  };
  return { ...real, startRun };
});

const TOPIC = 'advertising.funds.failed';
const crash = () => Object.assign(new Error('injected crash'), { code: 'E_CRASH' });

beforeAll(() => {
  resetJobs();
  registerServerJobs();
  const runtime = patchedRuntime();
  setEventTriggerRuntime(runtime);
  setStepRuntime(runtime);
});

afterEach(() => {
  faults.afterMatch = null;
  faults.afterStart = null;
  vi.restoreAllMocks();
});

afterAll(async () => {
  setEventTriggerRuntime(null);
  setStepRuntime(null);
  await closeJobsHarness();
  await dropSmallTenants();
  resetJobs();
}, 30_000);

const runJobs = (tenantId: string) => runJobsUntilIdle({ tenantIds: [tenantId], maxPasses: 500 });
const outcomes = (ran: RanJob[]) =>
  ran.filter((r) => r.job === WORKFLOWS_EVENT_TRIGGER_JOB).map((r) => r.outcome);

/** A tenant with one workflow on the topic, and an event of it that no job has taken yet. */
async function eventOf(): Promise<{ tenantId: string; workflowId: string; id: string }> {
  const workflowId = newId();
  const tenantId = await smallTenant([eventWorkflow(workflowId, { topic: TOPIC })]);
  await runJobs(tenantId);
  const id = await writeEventOf(tenantId, TOPIC, { chargeId: newId(), code: 'expired' });
  return { tenantId, workflowId, id };
}

/** What the starts of the tenant left, as counts, and the runs. */
async function left(tenantId: string) {
  const now = await written(tenantId);
  return {
    runs: now.runs.length,
    audits: startRows(now.audit).length,
    events: now.outbox.filter((e) => e.topic === 'workflow.run.start').length,
    skips: now.outbox.filter((e) => e.topic === 'workflow.run.skip').length,
    steps: now.steps.length,
    counted: now.usage.reduce((n, u) => n + Number(u.runs), 0),
  };
}
const NOTHING = { runs: 0, audits: 0, events: 0, skips: 0, steps: 0, counted: 0 };
const ONCE = { runs: 1, audits: 1, events: 1, skips: 0, steps: 1, counted: 1 };

/** All that is left of one start: one run of the event, done, named by its audit row. */
async function expectOnce(e: { tenantId: string; workflowId: string; id: string }) {
  expect(await left(e.tenantId)).toEqual(ONCE);
  const now = await written(e.tenantId);
  const [run] = now.runs as [Row];
  expect(run).toMatchObject({ trigger_key: `evt:${e.id}`, status: 'done' });
  expect(startRows(now.audit)[0]?.detail).toEqual({
    topic: TOPIC,
    started: [{ workflowId: e.workflowId, runId: run.id }],
    skipped: [],
  });
}

/** The queue job of the event, as the dispatcher sends it. */
const queued = (e: { tenantId: string; id: string }, attempt = 1): QueueJob => ({
  id: newId(),
  queue: 'automation',
  data: { v: 1, job: WORKFLOWS_EVENT_TRIGGER_JOB, tenantId: e.tenantId, ref: e.id, n: 0 },
  attempt,
  lastAttempt: false,
  createdOn: new Date(),
});
const queueOf = (complete: () => Promise<boolean>) =>
  ({ complete, fail: async () => true, send: async () => null }) as unknown as Queue;

describe('a crash of the event job', () => {
  it('(a) before the commit: nothing is written, and the job run again starts the run', async () => {
    const e = await eventOf();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    faults.afterMatch = async () => {
      faults.afterMatch = null;
      throw crash();
    };
    expect(await runJob(queued(e), { queue: queueOf(async () => true) })).toBe('failed');
    expect(await left(e.tenantId)).toEqual(NOTHING);
    // The event is still open and its pointer waits, as after a real crash.
    expect(outcomes(await runJobs(e.tenantId))).toEqual(['done']);
    await expectOnce(e);
  });

  it('(b) inside the commit, after startRun: all of it is rolled back and done again', async () => {
    const e = await eventOf();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let crashes = 0;
    faults.afterStart = async () => {
      if (crashes > 0) return;
      crashes++;
      throw crash();
    };
    expect(await runJob(queued(e), { queue: queueOf(async () => true) })).toBe('failed');
    expect(crashes).toBe(1);
    expect(await left(e.tenantId)).toEqual(NOTHING);
    expect(outcomes(await runJobs(e.tenantId))).toEqual(['done']);
    await expectOnce(e);
  });

  it('(b) inside the commit, the connection is lost: the same', async () => {
    const e = await eventOf();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // The answer to the kill is awaited below: the job may fail before it has come back.
    let killed: Promise<unknown[]> | undefined;
    faults.afterStart = async (tx) => {
      if (killed) return;
      const [row] = await (tx as TenantWriteTx).query<{ pid: number }>(
        'select pg_backend_pid() as pid',
        [],
      );
      // A backend may be ended by its own role.
      killed = withConn('client', 'tenant', (c) =>
        c.query('select pg_terminate_backend($1::int) as ended', [row?.pid]),
      );
      await killed;
    };
    expect(await runJob(queued(e), { queue: queueOf(async () => true) })).toBe('failed');
    expect(await killed).toEqual([{ ended: true }]);
    expect(await left(e.tenantId)).toEqual(NOTHING);
    expect(outcomes(await runJobs(e.tenantId))).toEqual(['done']);
    await expectOnce(e);
  });

  it('(c) after the commit: the job delivered again does nothing more', async () => {
    const e = await eventOf();
    const died = queueOf(() => Promise.reject(crash()));
    await expect(runJob(queued(e), { queue: died })).rejects.toThrow('injected crash');
    // The run stands; its first step waits in the outbox.
    expect(await left(e.tenantId)).toEqual(ONCE);
    expect(await runJob(queued(e, 2), { queue: queueOf(async () => true) })).toBe('skipped');
    expect(outcomes(await runJobs(e.tenantId))).toEqual(['skipped']);
    await expectOnce(e);
  });
});

// Three more points (the review of TADVS05A).
describe('a crash of the event job at other points', () => {
  it('between the starts of two workflows: neither run stays, and both are started again', async () => {
    const ids = [newId(), newId()];
    const tenantId = await smallTenant(ids.map((id) => eventWorkflow(id, { topic: TOPIC })));
    await runJobs(tenantId);
    const id = await writeEventOf(tenantId, TOPIC, { chargeId: newId(), code: 'expired' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let starts = 0;
    faults.afterStart = async () => {
      starts++;
      if (starts === 2) throw crash();
    };
    expect(await runJob(queued({ tenantId, id }), { queue: queueOf(async () => true) })).toBe(
      'failed',
    );
    expect(starts).toBe(2);
    expect(await left(tenantId)).toEqual(NOTHING);
    expect(outcomes(await runJobs(tenantId))).toEqual(['done']);
    expect(await left(tenantId)).toEqual({
      runs: 2,
      audits: 1,
      events: 2,
      skips: 0,
      steps: 2,
      counted: 2,
    });
    const { runs } = await written(tenantId);
    expect(runs.map((r) => r.workflow_id).sort()).toEqual([...ids].sort());
    for (const run of runs) expect(run.trigger_key).toBe(`evt:${id}`);
  });

  it('after the job is recorded done, before its audit row: the record goes with the run', async () => {
    const e = await eventOf();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let recorded = 0;
    faults.afterStart = async (given) => {
      faults.afterStart = null;
      const tx = given as { query: TenantWriteTx['query'] };
      const query = tx.query;
      tx.query = (async (sql: string, params?: unknown[]) => {
        const rows = await query(sql, params);
        if (!/insert into tenant\.jobs_done/.test(sql)) return rows;
        recorded++;
        throw crash();
      }) as typeof query;
    };
    expect(await runJob(queued(e), { queue: queueOf(async () => true) })).toBe('failed');
    expect(recorded).toBe(1);
    expect(await left(e.tenantId)).toEqual(NOTHING);
    expect(outcomes(await runJobs(e.tenantId))).toEqual(['done']);
    await expectOnce(e);
  });

  it('cut off by the time limit with the run written: the late commit is refused', async () => {
    const e = await eventOf();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let go: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      go = resolve;
    });
    let reached = false;
    faults.afterStart = async () => {
      faults.afterStart = null;
      reached = true;
      await held;
    };
    const options = { queue: queueOf(async () => true), timeLimitMs: 2000 };
    expect(await runJob(queued(e), options)).toBe('failed');
    expect(reached).toBe(true);
    expect(await left(e.tenantId)).toEqual(NOTHING);
    // The first attempt goes on while the event is delivered again.
    go();
    expect(outcomes(await runJobs(e.tenantId))).toEqual(['done']);
    await expectOnce(e);
  });
});

describe('the same event twice', () => {
  it('two jobs at the same moment on two connections: one starts the run, the other ends', async () => {
    const e = await eventOf();
    // Both have read the event as open and matched it before either goes on.
    let arrived = 0;
    let open: () => void = () => {};
    const both = new Promise<void>((resolve) => {
      open = resolve;
    });
    faults.afterMatch = async () => {
      arrived++;
      if (arrived === 2) open();
      await both;
    };
    // The first holds its transaction, with the run written, until the second waits for it.
    let waiting = 0;
    let starts = 0;
    faults.afterStart = async (tx) => {
      starts++;
      const [row] = await (tx as TenantWriteTx).query<{ pid: number }>(
        'select pg_backend_pid() as pid',
        [],
      );
      await vi.waitFor(
        async () => {
          const blocked = await withConn('admin', 'tenant', (c) =>
            c.query('select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))', [
              row?.pid,
            ]),
          );
          waiting = blocked.length;
          expect(waiting).toBe(1);
        },
        { timeout: 3000, interval: 20 },
      );
    };
    const queue = queueOf(async () => true);
    const ended = await Promise.all([runJob(queued(e), { queue }), runJob(queued(e), { queue })]);
    expect(ended.sort()).toEqual(['done', 'skipped']);
    expect({ arrived, waiting, starts }).toEqual({ arrived: 2, waiting: 1, starts: 1 });
    faults.afterMatch = null;
    faults.afterStart = null;
    await runJobs(e.tenantId);
    await expectOnce(e);
  });

  it('without any record that the job was done, the trigger key alone refuses a second run', async () => {
    const e = await eventOf();
    await runJobs(e.tenantId);
    await expectOnce(e);
    const job = jobByName(WORKFLOWS_EVENT_TRIGGER_JOB);
    if (!job) throw new Error('no job');
    const db = getTenantDb(e.tenantId);
    const ctx: JobContext = {
      job: job.name,
      tenantId: e.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db,
      actor: { userId: null, staffId: null, requestId: 'job:repeat' },
      event: { id: e.id, topic: TOPIC, payload: {}, createdAt: new Date() },
      idempotencyKey: `${job.name}:${e.id}`,
      commit: <T>(change: Change<T>) => commitChange(db, change),
    };
    await job.handler(ctx);
    expect(await left(e.tenantId)).toEqual({ ...ONCE, audits: 2, skips: 1 });
    const last = startRows((await written(e.tenantId)).audit).at(-1);
    expect(last?.detail).toEqual({
      topic: TOPIC,
      started: [],
      skipped: [{ workflowId: e.workflowId, reason: 'duplicate' }],
    });
  });
});
