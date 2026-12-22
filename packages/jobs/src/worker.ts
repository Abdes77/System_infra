// The worker loop (docs/design/part-02.md sections 2.5 to 2.7 and 4, "Processes"): a process that
// never stops. It keeps one lane (`lane.ts`) per tenant database of a list: the queue, the
// heartbeat, the jobs and the loops of that database. The list is asked for again every 60
// seconds (track TS6C): a new id gets a lane, an id that left loses it, and the other lanes never
// notice. On `stop()` every lane takes no new job, stops dispatching, leaves the live builds (a
// heartbeat without its build), lets the running jobs end for up to 25 seconds and closes its
// queue. A job cut off returns to the queue when it expires. A lost database connection is logged
// and tried again; it never ends the process.
import type { DbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  assertDispatchConfigured,
  dispatchDatabaseIds,
  type WorkerKind,
  type WorkQueueName,
} from '@erp/db/queue';
import {
  type Lane,
  type LaneSettings,
  logError,
  MIN_CLOSE_MS,
  pauses,
  settlesWithin,
  startLane,
} from './lane.ts';
import { configuredReporter, scrubMessage } from './registry.ts';
import { reportableError, settleReports, throttledReport } from './report.ts';

/** How long a stopping worker lets its running jobs end (design section 4). */
export const STOP_GRACE_MS = 25_000;
/** How often the list of tenant databases is asked for again. */
export const DATABASES_EVERY_MS = 60_000;
/** The pause before a queue that could not be opened is tried again. */
const REOPEN_MS = 5_000;
/** What `stop()` gives a lane beside the grace of its jobs; then it resolves without that lane. */
const STOP_SLACK_MS = 5_000;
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
   * test that plants an old failure deletes it itself.
   */
  tenantIds?: readonly string[];
  /** Sync and claim only these of the registered schedules (with `dispatch`, client only). */
  scheduleNames?: readonly string[];
  /**
   * The tenant databases to serve, asked for at the start and every `DATABASES_EVERY_MS` after
   * (default: every one with a dispatch URL). An answer that rejects changes nothing; one that
   * never comes is waited for, so the function has a time limit of its own.
   */
  databases?: () => Promise<readonly string[]>;
  /**
   * Test seam: a fixed list of tenant databases, never asked for again (not with `databases`). A
   * scratch `schema` exists in one database only, so a test that passes `schema` names that
   * database.
   */
  databaseIds?: readonly string[];
  /** Test seam: the pause between two looks at `databases` (default `DATABASES_EVERY_MS`). */
  refreshMs?: number;
  /** Test seam: the pause before a database that could not be opened is tried again (5000). */
  reopenMs?: number;
}

/** A running worker. `stop()` resolves once its queues are closed; it is safe to call again. */
export interface WorkerHandle {
  /** The id of its `jobs.workers` rows. */
  id: string;
  stop(): Promise<void>;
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
 * Starts the worker loop in this process. Resolves once every tenant database of the list was
 * tried once; a database that could not be reached is tried again every 5 seconds, a list that
 * could not be read likewise until it was read once. Throws `DbEnvError` (from
 * `assertDispatchConfigured`) when the queue's connection URL is not set.
 */
export async function startWorker(options: StartWorkerOptions): Promise<WorkerHandle> {
  const { role, kind, dispatch } = options;
  const queues = [...options.queues];
  const build = options.build ?? null;
  const graceMs = options.stopGraceMs ?? STOP_GRACE_MS;
  const refreshMs = options.refreshMs ?? DATABASES_EVERY_MS;
  const reopenMs = options.reopenMs ?? REOPEN_MS;
  if (options.databaseIds && options.databases) {
    throw new TypeError('startWorker takes databaseIds or databases, not both');
  }
  // The error names the variable.
  assertDispatchConfigured();
  if (!options.databases) {
    const configured = dispatchDatabaseIds();
    for (const databaseId of options.databaseIds ?? []) {
      if (!configured.includes(databaseId)) {
        throw new TypeError(`startWorker: no dispatch URL for tenant database "${databaseId}"`);
      }
    }
  }
  const databases = options.databases ?? (async () => dispatchDatabaseIds());
  const id = newId();
  const settings: LaneSettings = {
    id,
    startedAt: new Date(),
    role,
    kind,
    queues,
    dispatch,
    build,
    graceMs,
    reopenMs,
    ...(options.schema === undefined ? {} : { schema: options.schema }),
    ...(options.superviseIntervalSeconds === undefined
      ? {}
      : { superviseIntervalSeconds: options.superviseIntervalSeconds }),
    ...(options.tenantIds === undefined ? {} : { tenantIds: options.tenantIds }),
    ...(options.scheduleNames === undefined ? {} : { scheduleNames: options.scheduleNames }),
  };
  /** The databases that should have a lane, and the lanes there are, closing ones included. */
  const wanted = new Set<string>();
  const lanes = new Map<string, Lane>();
  const { pause, wake } = pauses();
  let stopping = false;
  let stopped: Promise<void> | null = null;

  /** Gives a database its lane; one whose lane still closes gets a new one after the close. */
  const openLane = (databaseId: string): void => {
    if (stopping) return;
    wanted.add(databaseId);
    if (!lanes.has(databaseId)) lanes.set(databaseId, startLane(databaseId, settings));
  };

  /** Closes the lane of a database. Resolves once it is closed; never rejects. */
  const closeLane = async (databaseId: string): Promise<void> => {
    wanted.delete(databaseId);
    const lane = lanes.get(databaseId);
    if (!lane) return;
    await lane.close();
    if (lanes.get(databaseId) === lane) lanes.delete(databaseId);
    // It came back meanwhile.
    if (wanted.has(databaseId)) openLane(databaseId);
  };

  /** Asks for the list once and starts what it changes, waiting for none of it. */
  const refresh = async (): Promise<boolean> => {
    let ids: Set<string>;
    try {
      // `openQueue` knows an id in lower case: two spellings are one database, so one lane.
      ids = new Set((await databases()).map((databaseId) => databaseId.toLowerCase()));
    } catch (error) {
      if (!stopping) logError('worker.error', { step: 'databases' }, error);
      return false;
    }
    if (stopping) return true;
    for (const databaseId of [...wanted]) if (!ids.has(databaseId)) void closeLane(databaseId);
    for (const databaseId of ids) openLane(databaseId);
    return true;
  };

  /** Asks again until the worker stops, one look after the other. Nobody waits for it. */
  const refreshLoop = async (read: boolean): Promise<void> => {
    let known = read;
    while (!stopping) {
      // Without any list yet there is no lane: that is tried again as soon as a database is.
      await pause(known ? refreshMs : Math.min(reopenMs, refreshMs));
      if (!stopping) known = (await refresh()) || known;
    }
  };

  if (options.databaseIds) for (const databaseId of options.databaseIds) openLane(databaseId);
  else void refreshLoop(await refresh());
  await Promise.all([...lanes.values()].map((lane) => lane.tried));

  const openIds = [...lanes.values()].filter((l) => l.isOpen()).map((l) => l.databaseId);
  console.log(
    `worker.started ${JSON.stringify({ id, kind, queues, dispatch, build, databases: openIds })}`,
  );

  const stop = async (): Promise<void> => {
    stopping = true;
    wake();
    console.log(`worker.stopping ${JSON.stringify({ id, kind, graceMs })}`);
    await Promise.all(
      [...lanes.values()].map(async (lane) => {
        // A database that hangs must not hold the process: it has the grace of its jobs and the
        // slack, one that never opened (it runs no job) the grace alone.
        const ms = Math.max(graceMs, MIN_CLOSE_MS) + (lane.isOpen() ? STOP_SLACK_MS : 0);
        if (await settlesWithin(ms, lane.close())) return;
        const error = new Error('the lane did not close in time');
        logError('worker.error', { step: 'close', databaseId: lane.databaseId }, error);
      }),
    );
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
