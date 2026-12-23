// The worker loop (docs/design/part-02.md sections 2.5 to 2.7 and 4, "Processes"): a process that
// never stops. It keeps one lane (`lane.ts`) per tenant database of a list: the queue, the
// heartbeat, the jobs and the loops of that database. The list is `queueDatabases()`, the
// environment and the registry together (TS6CS08), and is asked for again every 60
// seconds (track TS6C): a new id gets a lane, an id that left loses it, and the other lanes never
// notice. At the start `main` alone is opened without it: only the registry knows whether another
// database of the environment is a restored copy, or disabled. A list that fails, or has not
// answered after 30 seconds, closes and opens nothing. Every 10 seconds the worker writes on the
// platform which databases it serves (`ServesNote`), for the drain pass. On `stop()` every lane takes no new job, stops dispatching, leaves the live builds (a
// heartbeat without its build), lets the running jobs end for up to 25 seconds and closes its
// queue. A job cut off returns to the queue when it expires. A lost database connection is logged
// and tried again; it never ends the process.
import { type DbRole, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  assertDispatchConfigured,
  queueDatabases,
  type WorkerKind,
  type WorkQueueName,
} from '@erp/db/queue';
import {
  answersWithin,
  BEAT_MS,
  type Lane,
  type LaneSettings,
  logError,
  MIN_CLOSE_MS,
  namedDatabases,
  pauses,
  type ServedDatabase,
  type ServesNote,
  servesCursor,
  settlesWithin,
  startLane,
  turns,
} from './lane.ts';
import { configuredReporter, scrubMessage } from './registry.ts';
import { reportableError, settleReports, throttledReport } from './report.ts';

/** How long a stopping worker lets its running jobs end (design section 4). */
export const STOP_GRACE_MS = 25_000;
/** How often the list of tenant databases is asked for again. */
export const DATABASES_EVERY_MS = 60_000;
/** The database that is served whatever the platform answers, unless its registry row forbids it. */
const MAIN = 'main';
/** After this long a question to the platform counts as failed. */
const PLATFORM_WAIT_MS = 30_000;
/** How many lanes are opened at once, and after how long one that hangs counts no more. */
const OPEN_AT_ONCE = 8;
const OPEN_TURN_MS = 10_000;
/** How long a start waits for the first list and its lanes, once `main` was tried. */
const START_WAIT_MS = 5_000;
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
   * Test seam: the ids of the tenant databases to serve, asked for at the start and every
   * `DATABASES_EVERY_MS` after (default: `queueDatabases()`, with `main` opened before the first
   * answer). An answer that rejects, or does not come within 30 seconds, changes nothing. An id
   * has no kind here, so it is opened as a shared database.
   */
  databases?: () => Promise<readonly string[]>;
  /**
   * Test seam: a fixed list of tenant databases of the environment or the registry, never asked
   * for again (not with `databases`). A scratch `schema` exists in one database only, so a test that passes `schema` names that
   * database.
   */
  databaseIds?: readonly string[];
  /** Test seam: the pause between two looks at `databases` (default `DATABASES_EVERY_MS`). */
  refreshMs?: number;
  /** Test seam: the pause before a database that could not be opened is tried again (5000). */
  reopenMs?: number;
  /**
   * Test seam: whether the worker says on the platform which databases it serves (`ServesNote`).
   * Default true, but false with `tenantIds` or `schema`: such a worker serves only a part of a
   * database.
   */
  serves?: boolean;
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
 * tried once, but does not wait for a slow platform: 5 seconds after `main` was tried it resolves
 * all the same. A database that could not be reached is tried again every 5 seconds, a list that
 * could not be read likewise until it was read once. Throws `DbEnvError` (from
 * `assertDispatchConfigured`) when the queue's connection URL is not set, and `TypeError` for an id
 * of `databaseIds` nobody knows.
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
  const fixed = options.databaseIds && (await namedDatabases(options.databaseIds, 'startWorker'));
  const { databases } = options;
  const list = databases
    ? async (): Promise<ServedDatabase[]> =>
        (await databases()).map((databaseId) => ({ id: databaseId, kind: 'shared' }))
    : // Never the answer to an earlier look, which the 60 seconds of the cache would allow: a new
      // database would then wait for two looks.
      () => queueDatabases({ maxAgeMs: 0 });
  const id = newId();
  /** Whether the last look at the list failed: then nothing but `main` is opened. */
  let lookFailed = false;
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
    turn: turns(OPEN_AT_ONCE, OPEN_TURN_MS),
    // A database that is not open yet may have been retired since the last list that answered.
    mayOpen: (databaseId) => !lookFailed || databaseId === MAIN,
    ...(options.schema === undefined ? {} : { schema: options.schema }),
    ...(options.superviseIntervalSeconds === undefined
      ? {}
      : { superviseIntervalSeconds: options.superviseIntervalSeconds }),
    ...(options.tenantIds === undefined ? {} : { tenantIds: options.tenantIds }),
    ...(options.scheduleNames === undefined ? {} : { scheduleNames: options.scheduleNames }),
  };
  /** The databases that should have a lane, and the lanes there are, closing ones included. */
  const wanted = new Map<string, ServedDatabase>();
  const lanes = new Map<string, Lane>();
  const { pause, wake } = pauses();
  let stopping = false;
  let stopped: Promise<void> | null = null;

  /** Gives a database its lane; one whose lane still closes gets a new one after the close. */
  const openLane = (database: ServedDatabase): void => {
    if (stopping) return;
    wanted.set(database.id, database);
    if (!lanes.has(database.id)) lanes.set(database.id, startLane(database, settings));
  };

  /** Closes the lane of a database. Resolves once it is closed; never rejects. */
  const closeLane = async (databaseId: string): Promise<void> => {
    wanted.delete(databaseId);
    const lane = lanes.get(databaseId);
    if (!lane) return;
    await lane.close();
    if (lanes.get(databaseId) === lane) lanes.delete(databaseId);
    // It came back meanwhile.
    const again = wanted.get(databaseId);
    if (again) openLane(again);
  };

  /** Asks for the list once and starts what it changes, waiting for none of it. */
  const refresh = async (): Promise<boolean> => {
    let found: Map<string, ServedDatabase>;
    try {
      const answer = await answersWithin(PLATFORM_WAIT_MS, list());
      // `openQueue` knows an id in lower case: two spellings are one database, so one lane.
      found = new Map(
        answer.map(({ id, kind }) => [id.toLowerCase(), { id: id.toLowerCase(), kind }]),
      );
    } catch (error) {
      lookFailed = true;
      if (!stopping) logError('worker.error', { step: 'databases' }, error);
      return false;
    }
    lookFailed = false;
    if (stopping) return true;
    for (const databaseId of [...wanted.keys()]) {
      if (!found.has(databaseId)) void closeLane(databaseId);
    }
    for (const database of found.values()) openLane(database);
    return true;
  };

  /** Asks again until the worker stops, one look after the other. Nobody waits for it. */
  const refreshLoop = async (read: boolean): Promise<void> => {
    let known = read;
    while (!stopping) {
      // Without any list yet there is `main` at most: that is tried again as soon as a database is.
      await pause(known ? refreshMs : Math.min(reopenMs, refreshMs));
      if (!stopping) known = (await refresh()) || known;
    }
  };

  const says = options.serves ?? (options.tenantIds === undefined && options.schema === undefined);
  let saying: Promise<void> | null = null;
  /** Says which databases this worker serves: one write for all, never two at once. */
  const say = (): void => {
    if (!says || saying || stopping) return;
    const serves = [...lanes.values()].filter((l) => l.serves()).map((l) => l.databaseId);
    const note: ServesNote = { at: new Date().toISOString(), worker: id, serves };
    const write = async () =>
      platformApi(role).job_cursor_set(servesCursor(kind), JSON.stringify(note));
    saying = answersWithin(PLATFORM_WAIT_MS, write())
      .catch((error) => logError('worker.error', { step: 'serves' }, error))
      .finally(() => {
        saying = null;
      });
  };
  const sayTimer = setInterval(say, BEAT_MS);

  /** Every lane there is now was tried once. */
  const allTried = async (): Promise<void> => {
    await Promise.all([...lanes.values()].map((lane) => lane.tried));
  };
  if (fixed) {
    for (const database of fixed) openLane(database);
    await allTried();
  } else {
    if (!databases) openLane({ id: MAIN, kind: 'shared' });
    const first = refresh();
    void first.then(refreshLoop);
    // Without the registry's list as its source the start waits for what the test gave it.
    if (!databases) await allTried();
    const rest = first.then(allTried);
    if (databases) await rest;
    else await settlesWithin(START_WAIT_MS, rest);
  }

  const openIds = [...lanes.values()].filter((l) => l.isOpen()).map((l) => l.databaseId);
  console.log(
    `worker.started ${JSON.stringify({ id, kind, queues, dispatch, build, databases: openIds })}`,
  );
  say();

  const stop = async (): Promise<void> => {
    stopping = true;
    clearInterval(sayTimer);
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
    if (saying) await settlesWithin(STOP_SLACK_MS, saying);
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
