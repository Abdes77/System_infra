// One lane of a worker (track TS6C): what a worker process runs for one tenant database, from its
// opening to its close (docs/design/part-02.md sections 2.5 to 2.7). A lane opens one queue with
// pg-boss's supervise pass on, writes the worker's heartbeat before it takes a job and every 10
// seconds after, runs the jobs of its queues through `runJob`, and, when asked, dispatches the due
// pointers once a second, syncs its schedules and claims the due ones every 10 seconds (client
// only), and takes the final failures of queue `dead`. A database that cannot be opened is tried
// again until it is open or the lane closes. Every loop and timer belongs to the lane and ends
// with it: closing takes no new job, leaves the live builds (a heartbeat without its build), lets
// the running jobs end within the grace and closes the queue; after that the lane sends no query.
import type { DbRole } from '@erp/db';
import {
  JobFailure,
  type JobFailureInfo,
  MAX_CLAIM,
  openQueue,
  type Queue,
  type WorkerKind,
  type WorkHandler,
  type WorkQueueName,
} from '@erp/db/queue';
import { consumeDead } from './dead.ts';
import { buildsOverlap, dispatchOnce } from './dispatch.ts';
import { runJob } from './run.ts';
import { runSchedules, SCHEDULE_EVERY_MS, syncSchedules } from './schedules.ts';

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
/** The least time a closing lane gives a query under way (pg-boss's own least grace). */
export const MIN_CLOSE_MS = 1_000;
const MAX_LOG_MESSAGE = 300;

/**
 * One JSON line on stderr; only a code and a shortened message of an error. For the errors of
 * the worker's own passes (the queue, the database), never for an error a job may have made.
 */
export function logError(event: string, fields: Record<string, unknown>, error: unknown): void {
  const e = error as { code?: unknown; message?: unknown } | null | undefined;
  console.error(
    `${event} ${JSON.stringify({
      ...fields,
      code: typeof e?.code === 'string' ? e.code : undefined,
      message: String(e?.message ?? error).slice(0, MAX_LOG_MESSAGE),
    })}`,
  );
}

/** Pauses that one call ends: after `wake()` every pause, also a later one, is over at once. */
export interface Pauses {
  pause(ms: number): Promise<void>;
  wake(): void;
}

export function pauses(): Pauses {
  const wakers = new Set<() => void>();
  let awake = false;
  return {
    pause(ms) {
      if (awake) return Promise.resolve();
      return new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          wakers.delete(done);
          resolve();
        };
        const timer = setTimeout(done, ms);
        wakers.add(done);
      });
    },
    wake() {
      awake = true;
      for (const done of [...wakers]) done();
    },
  };
}

/** Resolves to true once `work` has settled, or to false after `ms`, whichever comes first. */
export async function settlesWithin(ms: number, work: Promise<unknown>): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const settled = () => true as const;
  try {
    return await Promise.race([work.then(settled, settled), late]);
  } finally {
    clearTimeout(timer);
  }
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

/** What every lane of one worker shares; the test seams are those of `StartWorkerOptions`. */
export interface LaneSettings {
  /** The worker's id: the key of its heartbeat row in every database. */
  id: string;
  startedAt: Date;
  role: Extract<DbRole, 'client' | 'admin'>;
  kind: Extract<WorkerKind, 'worker' | 'staff'>;
  queues: readonly WorkQueueName[];
  dispatch: boolean;
  build: string | null;
  /** How long running jobs may end when the lane closes. */
  graceMs: number;
  /** The pause before a database that could not be opened is tried again. */
  reopenMs: number;
  schema?: string;
  superviseIntervalSeconds?: number;
  tenantIds?: readonly string[];
  scheduleNames?: readonly string[];
}

export interface Lane {
  readonly databaseId: string;
  /** Resolves once the database was tried once (open or not), or the lane was told to close. */
  readonly tried: Promise<void>;
  /** True from the moment its queue is open until that queue is closed. */
  isOpen(): boolean;
  /**
   * Closes the lane; it cannot be opened again. An opening under way ends first. Resolves, and
   * never rejects, once its queue is closed; safe to call again.
   */
  close(): Promise<void>;
}

/** Starts the lane of one tenant database: opens it, and tries again until it is open. */
export function startLane(databaseId: string, settings: LaneSettings): Lane {
  const { id, kind, role, dispatch, build, graceMs, startedAt } = settings;
  const queues = [...settings.queues];
  const waitMs = Math.max(graceMs, MIN_CLOSE_MS);
  const { pause, wake } = pauses();
  // The loops, heartbeats and cleanups under way: they use the queue's connections.
  const running = new Set<Promise<unknown>>();
  const timers: ReturnType<typeof setInterval>[] = [];
  let open: Queue | null = null;
  let served = false;
  let closing = false;
  let closed: Promise<void> | null = null;
  let tried: () => void = () => {};
  const triedOnce = new Promise<void>((resolve) => {
    tried = resolve;
  });

  const track = (work: Promise<unknown>): void => {
    running.add(work);
    const ended = () => running.delete(work);
    work.then(ended, ended);
  };

  const beat = (queue: Queue, as: string | null) =>
    queue.beat({ id, kind, queues, build: as, startedAt });

  /** A heartbeat without its build, which `liveBuilds` does not count (T08ES16b). */
  const leave = async (queue: Queue): Promise<void> => {
    const left = beat(queue, null).catch((error) =>
      logError('worker.error', { step: 'leave', databaseId }, error),
    );
    await settlesWithin(waitMs, left);
  };

  /** Repeats `pass` until the lane closes; an error is logged and the pass runs again later. */
  const loop = async (
    step: string,
    everyMs: number,
    pass: () => Promise<boolean>,
  ): Promise<void> => {
    while (!closing) {
      let again = false;
      try {
        again = await pass();
      } catch (error) {
        logError('worker.error', { step, databaseId }, error);
      }
      if (!again) await pause(everyMs);
    }
  };

  let beaten = false;
  /** Opens the queue, beats and takes jobs; a lane told to close meanwhile takes none. */
  const openOnce = async (): Promise<Queue> => {
    const queue = await openQueue({
      databaseId,
      supervise: true,
      ...(settings.superviseIntervalSeconds === undefined
        ? {}
        : { superviseIntervalSeconds: settings.superviseIntervalSeconds }),
      ...(settings.schema === undefined ? {} : { schema: settings.schema }),
    });
    try {
      // A scratch schema of a test has its queues already, with the test's short limits.
      if (settings.schema === undefined && !closing) await queue.ensureQueues();
      if (closing) return queue;
      // The first heartbeat comes before the first job.
      beaten = true;
      await beat(queue, build);
      // Builds are counted as the dispatcher counts them (with `tenantIds`, a test: this worker).
      const counted = settings.tenantIds ? [id] : undefined;
      const since = new Date(Date.now() + SINCE_SLACK_MS);
      const handler = workHandler(queue, role, () => buildsOverlap(queue, counted, build), since);
      for (const name of queues) if (!closing) await queue.work(name, handler);
      return queue;
    } catch (error) {
      if (beaten) await leave(queue);
      beaten = false;
      await queue.close({ timeoutMs: MIN_CLOSE_MS }).catch(() => {});
      throw error;
    }
  };

  /** The loops and timers of an open lane. */
  const run = (queue: Queue): void => {
    timers.push(
      setInterval(() => {
        track(
          beat(queue, build).catch((error) =>
            logError('worker.error', { step: 'beat', databaseId }, error),
          ),
        );
      }, BEAT_MS),
    );
    // A worker scoped to `tenantIds` (a test) leaves the shared `jobs.failures` alone.
    if (settings.tenantIds === undefined) {
      const cleanup = () =>
        track(
          queue.failures
            .deleteOlderThan(FAILURE_DAYS)
            .catch((error) => logError('worker.error', { step: 'cleanup', databaseId }, error)),
        );
      cleanup();
      timers.push(setInterval(cleanup, CLEANUP_EVERY_MS));
    }
    if (dispatch) {
      const dispatchOptions = settings.tenantIds
        ? { tenantIds: settings.tenantIds, workerIds: [id] }
        : {};
      // A pass that found a full batch runs the next one at once.
      track(
        loop(
          'dispatch',
          DISPATCH_EVERY_MS,
          async () => (await dispatchOnce(queue, dispatchOptions)).claimed >= MAX_CLAIM,
        ),
      );
    }
    // A schedule is for a tenant job: the staff worker claims none.
    if (dispatch && role === 'client') {
      const scheduleOptions = {
        ...(settings.tenantIds ? { tenantIds: settings.tenantIds } : {}),
        ...(settings.scheduleNames ? { scheduleNames: settings.scheduleNames } : {}),
      };
      let synced = false;
      track(
        loop('schedules', SCHEDULE_EVERY_MS, async () => {
          if (!synced) {
            await syncSchedules(queue, scheduleOptions);
            synced = true;
          }
          await runSchedules(queue, scheduleOptions);
          return false;
        }),
      );
    }
    if (kind === 'worker') {
      track(
        loop('dead', DEAD_EVERY_MS, async () => {
          await consumeDead(queue, { role });
          return false;
        }),
      );
    }
  };

  /** Tries the database until it is open or the lane closes. */
  const openUntilOpen = async (): Promise<void> => {
    while (!closing) {
      try {
        open = await openOnce();
        if (!closing) {
          served = true;
          console.log(`worker.database_opened ${JSON.stringify({ id, databaseId })}`);
          run(open);
        }
        return;
      } catch (error) {
        // A database nobody wants any more needs no line about its opening.
        if (!closing) logError('worker.error', { step: 'open', databaseId }, error);
      } finally {
        tried();
      }
      await pause(settings.reopenMs);
    }
  };
  const opening = openUntilOpen();

  const close = async (): Promise<void> => {
    for (const timer of timers) clearInterval(timer);
    wake();
    tried();
    await opening;
    const queue = open;
    if (!queue) return;
    // The passes and heartbeats under way end first: a heartbeat with the build must not land
    // after the one without. One that hangs does not keep the lane taking jobs.
    if (!(await settlesWithin(waitMs, Promise.allSettled([...running])))) {
      const error = new Error('a pass under way did not end in time');
      logError('worker.error', { step: 'close', databaseId }, error);
    }
    // It leaves the live builds before its last jobs end (T08ES16b). Another build alone may then
    // close events; this one's last runs close none (`buildsOverlap` misses its own build).
    if (beaten) await leave(queue);
    // No new job from here; running jobs end within the grace, then the connections close.
    await queue
      .close({ timeoutMs: graceMs })
      .catch((error) => logError('worker.error', { step: 'close', databaseId }, error));
    open = null;
    if (served) console.log(`worker.database_closed ${JSON.stringify({ id, databaseId })}`);
  };

  return {
    databaseId,
    tried: triedOnce,
    isOpen: () => open !== null,
    close() {
      closing = true;
      closed ??= close();
      return closed;
    },
  };
}
