// TOBS02: background errors reach a reporter set through `configureJobs`, and never with the
// error's own message (it may hold a field value of the job's tenant). Runs on a scratch queue as
// `run.test.ts` does, with a recording reporter and a scrubber that withholds every message.
import type { Actor, Change, Json } from '@erp/db';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { type Queue, type QueueJob, type QueueName, WORK_QUEUES } from '@erp/db/queue';
import {
  createTestTenant,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureJobs,
  defineJob,
  enqueueJob,
  type JobErrorReporter,
  reportableError,
  reportStray,
  runJob,
  settleReports,
  stopOnSignal,
  throttledReport,
} from '../src/index.ts';
import { resetJobs, resetReportThrottle } from '../src/testing.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const jobName = () => `jobtest.${newId().replaceAll('-', '')}`;
const WITHHELD = 'error message withheld';
const withhold = () => WITHHELD;

interface Reported {
  error: Error;
  info: { requestId: string };
}

function recorder(): { reports: Reported[]; report: JobErrorReporter } {
  const reports: Reported[] = [];
  return {
    reports,
    report: (error, info) => {
      reports.push({ error: error as Error, info });
    },
  };
}

const everything = (r: Reported) => `${r.error.name}\n${r.error.message}\n${r.error.stack}`;

function queueing(name: string, payload: Json): Change<string> {
  const actor: Actor = { userId: null, staffId: newId(), requestId: newId() };
  return {
    actor,
    action: 'jobtest.queue',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => enqueueJob(tx, name, payload),
    audit: () => ({}),
    events: () => [{ topic: 'jobtest.queued', payload: {} }],
  };
}

const eventFor = (t: TestTenant, name: string) =>
  commitChange(getTenantDb(t.tenantId), queueing(name, {}));

/** The frame function that a failing handler leaves in the stack. */
function failingHandlerFrame(message: string): never {
  throw Object.assign(new TypeError(message), {
    code: 'Alice the tenant',
    cause: new Error('Alice is in the cause'),
    detail: 'Alice in a field',
  });
}

describe('reportableError', () => {
  it('(e) keeps the name and the frames of an Error, and writes its own message', () => {
    const original = new RangeError('secret value Alice');
    const out = reportableError(original, 'job x failed (error): withheld');
    expect(out).toBeInstanceOf(Error);
    expect(out.name).toBe('RangeError');
    expect(out.message).toBe('job x failed (error): withheld');
    const frames = (original.stack ?? '').split('\n').filter((l) => /^\s+at /.test(l));
    expect(frames.length).toBeGreaterThan(0);
    expect(out.stack).toBe(['RangeError: job x failed (error): withheld', ...frames].join('\n'));
    expect(out.stack).not.toContain('Alice');
    expect(Object.keys(out)).toEqual([]);
    expect((out as { cause?: unknown }).cause).toBeUndefined();
  });

  it('(e) a string or other non-error has the plain name and no frames', () => {
    for (const value of ['boom Alice', 42, null, undefined, {}, { name: 'X', stack: 5 }]) {
      const out = reportableError(value, 'm');
      expect(out.message).toBe('m');
      expect(out.stack).toBe(`${out.name}: m`);
    }
    expect(reportableError('boom', 'm').name).toBe('Error');
    expect(reportableError({ name: 'X', stack: 5 }, 'm').name).toBe('X');
  });

  it('(e) an odd name becomes Error', () => {
    for (const name of ['has space Alice', '1abc', '', 'x'.repeat(65), 'a\nb']) {
      const original = Object.assign(new Error('m'), { name });
      expect(reportableError(original, 'text').name).toBe('Error');
    }
    const original = Object.assign(new Error('m'), { name: 'My.Error$_1' });
    expect(reportableError(original, 'text').name).toBe('My.Error$_1');
  });

  it('(e) a multi-line message and a header that was cut at another name leave no message line', () => {
    const multi = new TypeError('line one Alice\n    at Alice (x.ts:1:2)\nlast Alice line');
    const out = reportableError(multi, 'written');
    expect(out.stack).not.toContain('Alice');
    expect(out.stack?.split('\n')[0]).toBe('TypeError: written');
    expect(out.stack?.split('\n').length).toBeGreaterThan(1);
    // The name was changed after the stack was captured: the header is cut by its last line.
    const renamed = new Error('first Alice\n    at Alice (x.ts:1:2)\nlast Alice');
    renamed.name = 'Renamed';
    const out2 = reportableError(renamed, 'written');
    expect(out2.name).toBe('Renamed');
    expect(out2.stack).not.toContain('Alice');
    expect(out2.stack?.split('\n').length).toBeGreaterThan(1);
  });
});

describe('reports of failed jobs', () => {
  let scratch: ScratchQueue;
  let queue: Queue;
  let plan: string;
  let a: TestTenant;
  let logged: string[];

  async function fetchWithin(name: QueueName, ms = 3_000): Promise<QueueJob[]> {
    const until = Date.now() + ms;
    for (;;) {
      const jobs = await queue.fetch(name);
      if (jobs.length > 0 || Date.now() > until) return jobs;
      await sleep(100);
    }
  }

  async function jobState(id: string) {
    const rows = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ state: string; output: unknown }>(
        `select state, output from ${scratch.schema}.job where id = $1`,
        [id],
      ),
    );
    return rows[0];
  }

  /** Defines a job whose handler throws `failingHandlerFrame(message)`. */
  function failingJob(message = 'value of the tenant: Alice\n    at Alice (x.ts:1:2)') {
    return defineJob({
      name: jobName(),
      queue: 'interactive',
      feature: 'core',
      async handler() {
        failingHandlerFrame(message);
      },
    });
  }

  /** Sends one queue job of `name`, runs its two attempts and resolves to both outcomes. */
  async function runBothAttempts(name: string) {
    const ref = await eventFor(a, name);
    const id = await queue.send('interactive', {
      v: 1,
      job: name,
      tenantId: a.tenantId,
      ref,
      n: 0,
    });
    const [first] = await fetchWithin('interactive');
    expect(first?.id).toBe(id);
    const one = await runJob(first as QueueJob, { queue, role: 'client' });
    const reportedAfterFirst = [...seenAfterFirst()];
    const [second] = await fetchWithin('interactive');
    expect([second?.id, second?.lastAttempt]).toEqual([id, true]);
    const two = await runJob(second as QueueJob, { queue, role: 'client' });
    return { id, one, two, reportedAfterFirst };
  }
  let seenAfterFirst: () => Reported[] = () => [];

  beforeAll(async () => {
    scratch = await scratchQueue({ retryDelay: 0, retryLimit: 1, expireInSeconds: 2 });
    queue = scratch.queue;
    plan = `jobtestplan${newId().replaceAll('-', '').slice(-12)}`;
    await withConn('migrator', 'platform', async (c) => {
      await c.query('insert into platform.plans (key, name) values ($1, $1)', [plan]);
      await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
      await c.query(
        `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')`,
        [plan],
      );
    });
    a = await createTestTenant({ planKey: plan });
  }, 30_000);
  afterAll(async () => {
    await scratch?.drop();
    if (a) await purgeTenant(a.tenantId);
  }, 30_000);
  beforeEach(() => {
    logged = [];
    resetReportThrottle();
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    resetJobs();
    configureJobs({});
    seenAfterFirst = () => [];
    for (const name of [...WORK_QUEUES, 'dead'] as QueueName[]) {
      for (;;) {
        const jobs = await queue.fetch(name, { batchSize: 50 });
        if (jobs.length === 0) break;
        for (const j of jobs) await queue.complete(name, j.id);
      }
    }
  });

  it('(a) reports a final failure once, on the last attempt, without the error message', async () => {
    const { reports, report } = recorder();
    configureJobs({ scrub: withhold, report });
    seenAfterFirst = () => reports;
    const job = failingJob();
    const { id, one, two, reportedAfterFirst } = await runBothAttempts(job.name);
    expect([one, two]).toEqual(['failed', 'failed']);
    expect(reportedAfterFirst).toEqual([]);
    expect(reports).toHaveLength(1);
    const [r] = reports as [Reported];
    expect(r.error.name).toBe('TypeError');
    expect(r.error.message).toBe(`job ${job.name} failed (error): ${WITHHELD}`);
    expect(r.info).toEqual({ requestId: id });
    expect(r.error.stack).toContain('failingHandlerFrame');
    expect(everything(r)).not.toContain('Alice');
    expect(everything(r)).not.toContain(a.tenantId);
    expect(JSON.stringify(r.info)).not.toContain('Alice');
    // What reached the queue and the log is what it was before this step.
    expect((await jobState(id))?.output).toEqual({ code: 'error', message: WITHHELD });
    expect(logged.join('\n')).not.toContain('Alice');
    expect(logged.join('\n')).not.toContain('failingHandlerFrame');
  });

  it('(b) one report per job name and code within the window', async () => {
    const { reports, report } = recorder();
    configureJobs({ scrub: withhold, report });
    const one = failingJob('first');
    const other = failingJob('second');
    await runBothAttempts(one.name);
    await runBothAttempts(one.name);
    expect(reports).toHaveLength(1);
    await runBothAttempts(other.name);
    expect(reports).toHaveLength(2);
    expect(reports[1]?.error.message).toContain(other.name);
    resetReportThrottle();
    await runBothAttempts(one.name);
    expect(reports).toHaveLength(3);
  });

  it('(c) a throwing and a rejecting reporter change nothing about the run', async () => {
    const rejections: unknown[] = [];
    const onRejection = (e: unknown) => rejections.push(e);
    process.on('unhandledRejection', onRejection);
    try {
      for (const report of [
        (() => {
          throw new Error('reporter threw Alice');
        }) as JobErrorReporter,
        (() => Promise.reject(new Error('reporter rejected Alice'))) as JobErrorReporter,
      ]) {
        resetReportThrottle();
        configureJobs({ scrub: withhold, report });
        const job = failingJob();
        const { id, one, two } = await runBothAttempts(job.name);
        expect([one, two]).toEqual(['failed', 'failed']);
        expect((await jobState(id))?.state).toBe('failed');
        expect((await jobState(id))?.output).toEqual({ code: 'error', message: WITHHELD });
        await settleReports(500);
      }
      await sleep(100);
    } finally {
      process.off('unhandledRejection', onRejection);
    }
    expect(rejections).toEqual([]);
  });

  it('(d) without a reporter nothing is reported and the run is unchanged', async () => {
    configureJobs({ scrub: withhold });
    const job = failingJob();
    const { id, one, two } = await runBothAttempts(job.name);
    expect([one, two]).toEqual(['failed', 'failed']);
    expect((await jobState(id))?.output).toEqual({ code: 'error', message: WITHHELD });
    // A call without `report` clears a reporter that was set.
    const { reports, report } = recorder();
    configureJobs({ scrub: withhold, report });
    configureJobs({ scrub: withhold });
    await runBothAttempts(failingJob().name);
    expect(reports).toEqual([]);
  });

  it('a failure without an error object (bad data) is reported on its last attempt', async () => {
    const { reports, report } = recorder();
    configureJobs({ scrub: withhold, report });
    const job = failingJob();
    const ref = await eventFor(a, job.name);
    const id = await queue.send('interactive', {
      v: 1,
      job: job.name,
      tenantId: a.tenantId,
      ref,
      n: 0,
    });
    const [fetched] = await fetchWithin('interactive');
    const data = { ...(fetched?.data as object), nonsense: 'Alice' };
    const first = { ...(fetched as QueueJob), data, lastAttempt: false };
    expect(await runJob(first, { queue, role: 'client' })).toBe('failed');
    expect(reports).toEqual([]);
    const [second] = await fetchWithin('interactive');
    expect(await runJob({ ...(second as QueueJob), data }, { queue, role: 'client' })).toBe(
      'failed',
    );
    expect(reports).toHaveLength(1);
    expect(reports[0]?.error.message).toContain('job (unknown) failed (bad_data)');
    expect(reports[0]?.info).toEqual({ requestId: id });
    expect(everything(reports[0] as Reported)).not.toContain('Alice');
  });
});

describe('throttle and settle', () => {
  beforeEach(() => resetReportThrottle());

  it('throttledReport does nothing without a reporter and does not count it as a report', () => {
    const { reports, report } = recorder();
    throttledReport(undefined, 'k', new Error('x'), { requestId: 'r' });
    throttledReport(report, 'k', new Error('x'), { requestId: 'r' });
    expect(reports).toHaveLength(1);
  });

  it('(f) settleReports resolves after its bound when a report never settles, and never rejects', async () => {
    let finish: () => void = () => {};
    const never: JobErrorReporter = () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      });
    throttledReport(never, 'never', new Error('x'), { requestId: 'r' });
    const started = Date.now();
    await settleReports(300);
    const took = Date.now() - started;
    expect(took).toBeGreaterThanOrEqual(250);
    expect(took).toBeLessThan(2000);
    // A bound above 5 s is cut to 5 s.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let done = false;
      const waiting = settleReports(60_000).then(() => {
        done = true;
      });
      await vi.advanceTimersByTimeAsync(4_900);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      await waiting;
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
    // It returns at once when the report settles.
    finish();
    const again = Date.now();
    await settleReports();
    expect(Date.now() - again).toBeLessThan(1000);
  });
});

describe('stray errors of a worker process', () => {
  type Listener = (...args: unknown[]) => void;
  const events = ['unhandledRejection', 'uncaughtException', 'SIGTERM', 'SIGINT'] as const;
  type Ev = (typeof events)[number];
  const listeners = (event: Ev) => process.listeners(event as 'SIGTERM') as unknown as Listener[];
  let had: Map<Ev, Listener[]>;
  let exit: ReturnType<typeof vi.spyOn>;
  let logged: string[];
  const added = (event: Ev) => listeners(event).filter((l) => !had.get(event)?.includes(l));

  beforeEach(() => {
    resetReportThrottle();
    logged = [];
    had = new Map(events.map((event) => [event, listeners(event)]));
    exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' '));
    });
  });
  afterEach(() => {
    for (const event of events) {
      for (const l of added(event)) process.removeListener(event, l as never);
    }
    vi.useRealTimers();
    vi.restoreAllMocks();
    configureJobs({});
  });

  it('reportStray writes the worker.error line and reports the scrubbed message with the worker id', async () => {
    const { reports, report } = recorder();
    configureJobs({ scrub: withhold, report });
    const error = Object.assign(new Error('amount Alice\n    at Alice (x.ts:1:2)'), {
      code: 'k_stray',
      cause: new Error('Alice'),
    });
    await reportStray('unhandled', error, 'worker-1');
    expect(logged).toEqual([
      `worker.error ${JSON.stringify({ step: 'unhandled', code: 'k_stray', message: WITHHELD })}`,
    ]);
    expect(reports).toHaveLength(1);
    expect(reports[0]?.error.message).toBe(`worker unhandled: ${WITHHELD}`);
    expect(reports[0]?.error.name).toBe('Error');
    expect(reports[0]?.info).toEqual({ requestId: 'worker-1' });
    expect(everything(reports[0] as Reported)).not.toContain('Alice');
    // The same step and code within the window is reported once; a string error has no code.
    await reportStray('unhandled', error, 'worker-1');
    await reportStray('unhandled', 'a string Alice', 'worker-1');
    await reportStray('uncaught', 'a string Alice', 'worker-1');
    expect(reports.map((r) => r.error.message)).toEqual([
      `worker unhandled: ${WITHHELD}`,
      `worker unhandled: ${WITHHELD}`,
      `worker uncaught: ${WITHHELD}`,
    ]);
    expect(logged).toHaveLength(4);
  });

  it('(g) an uncaught exception stops claiming first, waits at most about 2 s for the report, then exits 1', async () => {
    const pendingReports: Array<() => void> = [];
    const report: JobErrorReporter = () =>
      new Promise<void>((resolve) => {
        pendingReports.push(resolve);
      });
    configureJobs({ scrub: withhold, report });
    const order: string[] = [];
    const stop = vi.fn(async () => {
      order.push('stop');
    });
    stopOnSignal({ id: 'w-1', stop });
    const [onRejection] = added('unhandledRejection');
    const [onException] = added('uncaughtException');
    expect(onRejection).toBeTypeOf('function');
    expect(onException).toBeTypeOf('function');

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onException?.(new Error('boom Alice'), 'uncaughtException');
    expect(stop).toHaveBeenCalledTimes(1);
    expect(pendingReports).toHaveLength(1);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_900);
    expect(exit).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(exit.mock.calls).toEqual([[1]]);
    for (const resolve of pendingReports) resolve();
  });

  it('(g) an uncaught exception exits at once without a reporter, and an unhandled rejection never exits', async () => {
    configureJobs({ scrub: withhold });
    const stop = vi.fn(async () => {});
    stopOnSignal({ id: 'w-2', stop });
    const [onRejection] = added('unhandledRejection');
    const [onException] = added('uncaughtException');
    onRejection?.(new Error('Alice'), Promise.resolve());
    await sleep(20);
    expect(exit).not.toHaveBeenCalled();
    onException?.(new Error('Alice'), 'uncaughtException');
    expect(exit.mock.calls).toEqual([[1]]);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(logged.join('\n')).not.toContain('Alice');
  });

  it('a worker whose stop throws still exits', () => {
    configureJobs({ scrub: withhold });
    stopOnSignal({
      id: 'w-3',
      stop: () => {
        throw new Error('stop failed');
      },
    });
    const [onException] = added('uncaughtException');
    onException?.(new Error('x'), 'uncaughtException');
    expect(exit.mock.calls).toEqual([[1]]);
  });
});
