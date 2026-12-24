// The worker loop (docs/design/part-02.md sections 2.5 to 2.7 and 4, "Processes"): a process that
// never stops. Per configured tenant database it opens one queue with pg-boss's supervise pass on,
// writes its heartbeat into `jobs.workers` before it takes a job and every 10 seconds after, runs
// the jobs of its queues through `runJob`, and, when asked, dispatches the due pointers once a
// second, syncs its schedules at start and claims the due ones every 10 seconds (client only),
// and takes the final failures of queue `dead`. On `stop()` it takes no new job, stops
// dispatching, leaves the live builds (a heartbeat without its build), lets the running jobs end for
// up to 25 seconds and closes its queues. A job cut off
// returns to the queue when it expires. A lost database connection is logged and tried again; it
// never ends the process.
import { appRegionProblem, type DbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  assertDispatchConfigured,
  JobFailure,
  type JobFailureInfo,
  localDispatchIds,
  MAX_CLAIM,
  openQueue,
  type Queue,
  type WorkerKind,
  type WorkHandler,
  type WorkQueueName,
} from '@erp/db/queue';
import { consumeDead } from './dead.ts';
import { buildsOverlap, dispatchOnce } from './dispatch.ts';
import { configuredReporter, scrubMessage } from './registry.ts';
import { reportableError, settleReports, throttledReport } from './report.ts';
import { runJob } from './run.ts';
import { runSchedules, SCHEDULE_EVERY_MS, syncSchedules } from './schedules.ts';

/** How long a stopping worker lets its running jobs end (design section 4). */
export const STOP_GRACE_MS = 25_000;
/** The heartbeat interval in milliseconds. */
export const BEAT_MS = 10_000;
/** The pause between two dispatch passes that found fewer than 500 pointers. */
export const DISPATCH_EVERY_MS = 1_000;
/**
 * How long after its first heartbeat an event still counts as one an older build may have sent
 * without a job of this build (T08ES16b; `runJob`'s `since`): the clocks of the process and the
 * database may differ by that much.
 */
const SINCE_SLACK_MS = 10_000;
/** The pause between two passes over queue `dead` (its polling interval). */
const DEAD_EVERY_MS = 2_000;
/** How often old rows of `jobs.failures` are deleted, and from what age (days). */
const CLEANUP_EVERY_MS = 60 * 60 * 1000;
const FAILURE_DAYS = 90;
/** The pause before a queue that could not be opened is tried again. */
const REOPEN_MS = 5_000;
/** How often a worker that left out a database its environment names asks again whose it is. */
export const RELIST_MS = 30_000;
const MAX_LOG_MESSAGE = 300;

export interface StartWorkerOptions {
  /** The database role the jobs run in. */
  role: Extract<DbRole, 'client' | 'admin'>;
  /** The kind of the heartbeat row; a `worker` also takes the final failures of `dead`. */
  kind: Extract<WorkerKind, 'worker' | 'staff'>;
  /** The queues whose jobs this process runs. */
  queues: readonly WorkQueueName[];
  /** Runs one dispatch pass a second (the client worker only). */
  dispatch: boolean;
  /** The build this process runs, written into the heartbeat. */
  build?: string | null;
  /** Test seam: how long running jobs may end on stop (default 25000). */
  stopGraceMs?: number;
  /** Test seam: a scratch pg-boss schema; its queues were created by the test. */
  schema?: string;
  /** Test seam: pg-boss's supervise interval in seconds (default 10). */
  superviseIntervalSeconds?: number;
  /**
   * Test seam: dispatch only the pointers of these tenants, and queue scheduled jobs only for
   * them (tests share one database). With `tenantIds` and no `scheduleNames` no schedule runs.
   * With `tenantIds` the worker deletes no old row of `jobs.failures`: the table is shared, and a
   * test that plants an old failure deletes it itself. Its queues are opened scoped to them
   * (TS10AS16): its work loops, its dead consumer and its supervise timer take and expire the
   * jobs of these tenants only.
   */
  tenantIds?: readonly string[];
  /** Sync and claim only these of the registered schedules (with `dispatch`, client only). */
  scheduleNames?: readonly string[];
  /**
   * Test seam: the tenant databases to open (default: `localDispatchIds`, those with a dispatch URL
   * the deployment's region serves; for the role `admin` of every region). A scratch `schema`
   * exists in one database only, so a test that passes `schema` names that database.
   */
  databaseIds?: readonly string[];
  /** Test seam: the pause before the databases left out are asked for again (default 30000). */
  relistMs?: number;
}

/** A running worker. `stop()` resolves once its queues are closed; it is safe to call again. */
export interface WorkerHandle {
  /** The id of its `jobs.workers` rows. */
  id: string;
  stop(): Promise<void>;
}

/**
 * One JSON line on stderr; only a code and a shortened message of an error. For the errors of
 * the worker's own passes (the queue, the database), never for an error a job may have made.
 */
function logError(event: string, fields: Record<string, unknown>, error: unknown): void {
  const e = error as { code?: unknown; message?: unknown } | null | undefined;
  console.error(
    `${event} ${JSON.stringify({
      ...fields,
      code: typeof e?.code === 'string' ? e.code : undefined,
      message: String(e?.message ?? error).slice(0, MAX_LOG_MESSAGE),
    })}`,
  );
}

/** What the line of a stray error keeps of a code: the shape the runner keeps (`run.ts`). */
const CODE = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * The line of an unhandled rejection or an uncaught exception. Unlike the errors of the worker's
 * own passes it is anybody's: a promise that a job's handler did not wait for rejects here, a
 * timer it left behind throws here, and the text may hold data of the tenant the job ran for.
 * As for a failed run, the line keeps the code when it looks like one, and the message only
 * through the scrubber of failure messages (`scrubMessage`).
 */
function logStray(
  step: 'unhandled' | 'uncaught',
  error: unknown,
): { code: string | undefined; message: string } {
  const e = error as { code?: unknown; message?: unknown } | null | undefined;
  let message: string;
  try {
    message = String(scrubMessage(String(e?.message ?? error))).slice(0, MAX_LOG_MESSAGE);
  } catch {
    // A scrubber that throws must not show its input.
    message = 'error message withheld (the scrubber failed)';
  }
  const code = typeof e?.code === 'string' && CODE.test(e.code) ? e.code : undefined;
  console.error(`worker.error ${JSON.stringify({ step, code, message })}`);
  return { code, message };
}

/**
 * Writes the `worker.error` line of a stray error, then hands it to the configured reporter
 * (TOBS02): the report holds the scrubbed message of that line, never the error's own, and the
 * frames of its stack. Resolves when the report has settled, after 2 s at the latest.
 */
export async function reportStray(
  step: 'unhandled' | 'uncaught',
  error: unknown,
  workerId: string,
): Promise<void> {
  const line = logStray(step, error);
  try {
    throttledReport(
      configuredReporter(),
      `worker:${step}:${line.code ?? 'none'}`,
      reportableError(error, `worker ${step}: ${line.message}`),
      { requestId: workerId },
    );
  } catch {
    // Reporting never changes what the worker does next.
  }
  await settleReports(2000);
}

/**
 * The handler of `queue.work`: one `runJob`. The runner settles a job itself (complete, fail);
 * under `work` pg-boss settles it after the handler, so the runner's settle of this job is
 * answered here and handed to pg-boss: a fail becomes a thrown `JobFailure` with the runner's
 * cleaned `{ code, message }`, a complete becomes a normal return. One job, one settle.
 */
function workHandler(
  queue: Queue,
  role: DbRole,
  overlap: () => Promise<boolean>,
  since: Date,
): WorkHandler {
  return async (job) => {
    let failure: JobFailureInfo | null = null;
    const view: Queue = {
      ...queue,
      async complete(name, id) {
        if (name === job.queue && id === job.id) return true;
        return queue.complete(name, id);
      },
      async fail(name, id, info) {
        if (name === job.queue && id === job.id) {
          failure = info;
          return true;
        }
        return queue.fail(name, id, info);
      },
    };
    await runJob(job, { queue: view, role, overlap, since });
    const failed = failure as JobFailureInfo | null;
    if (failed) throw new JobFailure(failed.code, failed.message);
  };
}

/**
 * Starts the worker loop in this process, on the tenant databases with a dispatch URL that the
 * deployment's region serves (as `admin`: on all); without one it waits, and a database whose URL
 * is added later needs a restart. While one its environment names is left out (another region
 * serves it, or the list of databases could not be read), it asks again every 30 seconds and opens
 * what turns out to be its own. Resolves once every one of them was tried once; a
 * database that could not be reached is tried again every 5 seconds. Throws `DbEnvError` (from
 * `assertDispatchConfigured`: never in a regional deployment) when the queue's connection URL is
 * not set.
 */
export async function startWorker(options: StartWorkerOptions): Promise<WorkerHandle> {
  const { role, kind, dispatch } = options;
  const queues = [...options.queues];
  const build = options.build ?? null;
  const graceMs = options.stopGraceMs ?? STOP_GRACE_MS;
  // The error names the variable.
  assertDispatchConfigured();
  // Given databases stay as given, whatever their region; each needs a dispatch URL.
  const reachable = await localDispatchIds(undefined, options.databaseIds ? 'admin' : role);
  const databaseIds = options.databaseIds ? [...options.databaseIds] : reachable;
  for (const databaseId of databaseIds) {
    if (!reachable.includes(databaseId)) {
      throw new TypeError(`startWorker: no dispatch URL for tenant database "${databaseId}"`);
    }
  }
  const id = newId();
  const startedAt = new Date();
  const open = new Map<string, Queue>();
  const loops: Promise<void>[] = [];
  const wakers = new Set<() => void>();
  let stopping = false;
  let stopped: Promise<void> | null = null;

  /** Waits `ms`, or less when the worker stops. */
  const pause = (ms: number) =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        wakers.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      wakers.add(done);
    });

  const beat = async (queue: Queue) => {
    await queue.beat({ id, kind, queues, build, startedAt });
  };

  /** A worker scoped to `tenantIds` (a test) leaves the shared `jobs.failures` alone. */
  const cleans = options.tenantIds === undefined;
  const cleanup = (queue: Queue) =>
    queue.failures
      .deleteOlderThan(FAILURE_DAYS)
      .catch((error) =>
        logError('worker.error', { step: 'cleanup', databaseId: queue.databaseId }, error),
      );

  /** Repeats `pass` until the worker stops; an error is logged and the pass runs again later. */
  const loop = (
    step: string,
    queue: Queue,
    everyMs: number,
    pass: () => Promise<boolean>,
  ): Promise<void> =>
    (async () => {
      while (!stopping) {
        let again = false;
        try {
          again = await pass();
        } catch (error) {
          logError('worker.error', { step, databaseId: queue.databaseId }, error);
        }
        if (!again && !stopping) await pause(everyMs);
      }
    })();

  /** Opens the queue of one database, beats, and starts its work and loops. */
  const openLane = async (databaseId: string): Promise<void> => {
    let queue: Queue | null = null;
    try {
      queue = await openQueue({
        databaseId,
        supervise: true,
        ...(options.superviseIntervalSeconds === undefined
          ? {}
          : { superviseIntervalSeconds: options.superviseIntervalSeconds }),
        ...(options.schema === undefined ? {} : { schema: options.schema }),
        ...(options.tenantIds ? { tenantIds: options.tenantIds } : {}),
      });
      // A scratch schema of a test has its queues already, with the test's short limits.
      if (options.schema === undefined) await queue.ensureQueues();
      // The first heartbeat comes before the first job.
      await beat(queue);
      // Builds are counted as the dispatcher counts them (with `tenantIds`, a test: this worker).
      const counted = options.tenantIds ? [id] : undefined;
      const lane = queue;
      const since = new Date(Date.now() + SINCE_SLACK_MS);
      const handler = workHandler(queue, role, () => buildsOverlap(lane, counted, build), since);
      for (const name of queues) await queue.work(name, handler);
      // A stop meanwhile has not seen this queue: it is closed here instead.
      if (stopping) throw new Error('the worker stopped while it started');
    } catch (error) {
      await queue?.close({ timeoutMs: 1000 }).catch(() => {});
      throw error;
    }
    const q = queue;
    open.set(databaseId, q);
    if (cleans) void cleanup(q);
    if (dispatch) {
      const dispatchOptions = options.tenantIds
        ? { tenantIds: options.tenantIds, workerIds: [id] }
        : {};
      // A pass that found a full batch runs the next one at once.
      loops.push(
        loop(
          'dispatch',
          q,
          DISPATCH_EVERY_MS,
          async () => (await dispatchOnce(q, dispatchOptions)).claimed >= MAX_CLAIM,
        ),
      );
    }
    // A schedule is for a tenant job: the staff worker claims none.
    if (dispatch && role === 'client') {
      const scheduleOptions = {
        ...(options.tenantIds ? { tenantIds: options.tenantIds } : {}),
        ...(options.scheduleNames ? { scheduleNames: options.scheduleNames } : {}),
      };
      let synced = false;
      loops.push(
        loop('schedules', q, SCHEDULE_EVERY_MS, async () => {
          if (!synced) {
            await syncSchedules(q, scheduleOptions);
            synced = true;
          }
          await runSchedules(q, scheduleOptions);
          return false;
        }),
      );
    }
    if (kind === 'worker') {
      loops.push(
        loop('dead', q, DEAD_EVERY_MS, async () => {
          await consumeDead(q, { role });
          return false;
        }),
      );
    }
  };

  /** Tries one database until it is open or the worker stops. */
  const reopen = async (databaseId: string): Promise<void> => {
    while (!stopping) {
      await pause(REOPEN_MS);
      if (stopping) return;
      try {
        await openLane(databaseId);
        return;
      } catch (error) {
        logError('worker.error', { step: 'open', databaseId }, error);
      }
    }
  };

  const started = new Set<string>();
  const start = async (databaseId: string): Promise<void> => {
    started.add(databaseId);
    try {
      await openLane(databaseId);
    } catch (error) {
      logError('worker.error', { step: 'open', databaseId }, error);
      loops.push(reopen(databaseId));
    }
  };

  /** Asks for the databases left out until every one the environment names is open or it stops. */
  const relist = async (named: number): Promise<void> => {
    while (!stopping && started.size < named) {
      await pause(options.relistMs ?? RELIST_MS);
      if (stopping) return;
      try {
        for (const databaseId of await localDispatchIds(undefined, role)) {
          if (!stopping && !started.has(databaseId)) await start(databaseId);
        }
      } catch (error) {
        logError('worker.error', { step: 'relist' }, error);
      }
    }
  };

  for (const databaseId of databaseIds) await start(databaseId);
  // An unfit APP_REGION serves none until the process starts anew with another one.
  if (!options.databaseIds && appRegionProblem() === null) {
    const named = (await localDispatchIds(undefined, 'admin')).length;
    if (started.size < named) loops.push(relist(named));
  }

  const beats = setInterval(() => {
    for (const q of open.values()) {
      beat(q).catch((error) =>
        logError('worker.error', { step: 'beat', databaseId: q.databaseId }, error),
      );
    }
  }, BEAT_MS);
  const cleanups = setInterval(() => {
    if (cleans) for (const q of open.values()) void cleanup(q);
  }, CLEANUP_EVERY_MS);

  console.log(
    `worker.started ${JSON.stringify({ id, kind, queues, dispatch, build, databases: [...open.keys()] })}`,
  );

  const stop = async (): Promise<void> => {
    stopping = true;
    clearInterval(beats);
    clearInterval(cleanups);
    for (const wake of [...wakers]) wake();
    console.log(`worker.stopping ${JSON.stringify({ id, kind, graceMs })}`);
    // The dispatch and dead passes under way end first: they use the queue's connections.
    await Promise.allSettled(loops);
    // It leaves the live builds before its last jobs end (T08ES16b): a heartbeat without its
    // build, which `liveBuilds` does not count. Another build alone may then close events; this
    // one's last runs close none (`buildsOverlap` misses this process's own build).
    await Promise.allSettled(
      [...open.values()].map((q) =>
        q
          .beat({ id, kind, queues, build: null, startedAt })
          .catch((error) =>
            logError('worker.error', { step: 'leave', databaseId: q.databaseId }, error),
          ),
      ),
    );
    // No new job from here; running jobs end within the grace, then the connections close.
    await Promise.allSettled(
      [...open.values()].map((q) =>
        q
          .close({ timeoutMs: graceMs })
          .catch((error) =>
            logError('worker.error', { step: 'close', databaseId: q.databaseId }, error),
          ),
      ),
    );
    open.clear();
    console.log(`worker.stopped ${JSON.stringify({ id, kind })}`);
  };

  return {
    id,
    stop() {
      stopped ??= stop();
      return stopped;
    },
  };
}

/**
 * Process wiring of a worker entry: `SIGTERM` or `SIGINT` stops the worker and exits 0 (1 when
 * the stop failed). An unhandled rejection is logged (and reported) instead of ending the process.
 * An uncaught exception ends it with exit code 1, as Node does, but with the worker's own line in
 * place of Node's print of the error: both lines hold the error's code and no text of it
 * (`logStray`). It stops claiming first; with a reporter it waits up to 2 s for the report.
 */
export function stopOnSignal(worker: WorkerHandle): void {
  process.on('unhandledRejection', (error) => {
    void reportStray('unhandled', error, worker.id).catch(() => {});
  });
  process.on('uncaughtException', (error) => {
    // Claiming stops first, before anything is awaited.
    try {
      void worker.stop().catch(() => {});
    } catch {
      // The exit below does not depend on it.
    }
    const reported = reportStray('uncaught', error, worker.id).catch(() => {});
    // Without a reporter there is nothing to wait for: exit at once.
    if (!configuredReporter()) process.exit(1);
    else void reported.then(() => process.exit(1));
  });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      worker.stop().then(
        () => process.exit(0),
        (error) => {
          logError('worker.error', { step: 'stop' }, error);
          process.exit(1);
        },
      );
    });
  }
}
