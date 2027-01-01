// One lane of a worker (track TS6C): what a worker process runs for one tenant database, from its
// opening to its close (docs/design/part-02.md sections 2.5 to 2.7). A lane opens one queue with
// pg-boss's supervise pass on, writes the worker's heartbeat before it takes a job and every 10
// seconds after, runs the jobs of its queues through `runJob`, and, when asked, dispatches the due
// pointers once a second, syncs its schedules and claims the due ones every 10 seconds (client
// only), and takes the final failures of queue `dead`. A database that cannot be opened is tried
// again until it is open or the lane closes; the lanes of one worker take turns at that (`turns`).
// Every loop and timer belongs to the lane and ends
// with it: closing takes no new job, leaves the live builds (a heartbeat without its build), lets
// the running jobs end within the grace and closes the queue; after that the lane sends no query.
//
// A lane also knows how long its database has been idle (TS6CS09a). Its activity: its opening, a
// claimed pointer, a job that runs, a scheduled job it sent, and a new touch (`Lane.touched`). The
// worker (`worker.ts`) asks an idle one whether it may sleep (`Lane.rest`) and closes it. On a
// dedicated database that may sleep, a schedule with `mayWait` is claimed only when `mayWaitDue`
// allows it, and jobs run inside `withoutTouch`; elsewhere everything is as if there were no sleep.
//
// The staff worker's lane sleeps by itself, on its own note (TS6CS09b). It does not dispatch, so
// what its jobs commit touches the database like a write of the API: that wakes the client lane,
// which does. It does not take the final failures of queue `dead` either, so it sends a touch of
// its own when a run of it has failed for the last time.
//
// A worker whose jobs open their tenants by reach (`tenantRole`, track T12H) opens no queue of a
// database this process does not reach: no job is taken there and no heartbeat written, so that a
// drain pass or a worker of another host serves it. The lane asks again later. One that is open
// asks before each heartbeat; when the answer is `off` it writes none and the worker closes it and
// starts it anew.
//
// The sign of life of a worker (`ServesNote`, TS6CS08) is here too, since the worker writes it and
// the drain pass reads it: one job cursor of the platform per kind and region, `jobs.serves:<kind>`
// (`regionCursor`: the workers of two regions never overwrite each other's), which
// names the databases the worker serves, so the drain pass leaves them alone without asking them.
import { type DbRole, regionCursor, tenantReach, touchDatabase, withoutTouch } from '@erp/db';
import {
  JobFailure,
  type JobFailureInfo,
  localDispatchIds,
  MAX_CLAIM,
  openQueue,
  QUEUE_NAMES,
  type Queue,
  type QueueDatabase,
  queueDatabases,
  type WorkerKind,
  type WorkHandler,
  type WorkQueueName,
} from '@erp/db/queue';
import { consumeDead } from './dead.ts';
import { buildsOverlap, dispatchOnce } from './dispatch.ts';
import { registeredSchedules } from './registry.ts';
import { runJob } from './run.ts';
import { runSchedules, type ScheduleOptions, syncSchedules, wakingSchedules } from './schedules.ts';
import {
  ASK_AGAIN_MS,
  decideSleep,
  type MayWaitTimes,
  mayAsk,
  mayWaitDue,
  type SleepDecision,
  type SleepNote,
} from './sleep.ts';

/** The heartbeat interval in milliseconds. */
export const BEAT_MS = 10_000;
/** A lane whose last heartbeat landed longer ago than this does not count as serving. */
export const BEAT_LOST_MS = 3 * BEAT_MS;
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
/** After this long the question whether a database may sleep counts as failed. */
const REST_WAIT_MS = 30_000;
/** How often old rows of `jobs.failures` are deleted, and from what age (days). */
const CLEANUP_EVERY_MS = 60 * 60 * 1000;
const FAILURE_DAYS = 90;
/** SQLSTATE invalid_password. */
const WRONG_PASSWORD = '28P01';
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

/** What `work` resolves to, or an error with the code `TIMEOUT` when it takes longer than `ms`. */
export async function answersWithin<T>(ms: number, work: Promise<T>): Promise<T> {
  if (await settlesWithin(ms, work)) return work;
  throw Object.assign(new Error(`no answer within ${ms} ms`), { code: 'TIMEOUT' });
}

/** One turn: it waits until `mine` resolves, and lasts until `end` is called or its time is over. */
export interface Turn {
  /** Resolves when the turn has begun, or when it was left. */
  mine: Promise<void>;
  /** Ends the turn, or gives up waiting for it; safe to call again. */
  end(): void;
  /** Gives up waiting for the turn; one that has begun goes on. */
  leave(): void;
}

/**
 * Turns in the order asked for, at most `most` at once. One that lasts longer than `limitMs` counts
 * no more, so what hangs cannot keep the others waiting for ever.
 */
export function turns(most: number, limitMs: number): () => Turn {
  const waiting = new Set<() => void>();
  let under = 0;
  const next = (): void => {
    for (const begin of waiting) {
      if (under >= most) return;
      waiting.delete(begin);
      under++;
      begin();
    }
  };
  return () => {
    let state: 'waits' | 'runs' | 'over' = 'waits';
    let timer: ReturnType<typeof setTimeout> | undefined;
    let resolveMine: () => void = () => {};
    const mine = new Promise<void>((resolve) => {
      resolveMine = resolve;
    });
    const begin = (): void => {
      state = 'runs';
      timer = setTimeout(end, limitMs);
      resolveMine();
    };
    const end = (): void => {
      if (state === 'runs') under--;
      if (state === 'waits') waiting.delete(begin);
      state = 'over';
      clearTimeout(timer);
      resolveMine();
      next();
    };
    waiting.add(begin);
    next();
    return {
      mine,
      end,
      leave() {
        if (state === 'waits') end();
      },
    };
  };
}

/** A tenant database as a worker or a drain pass serves it. */
export type ServedDatabase = Pick<QueueDatabase, 'id' | 'kind'>;

/**
 * The databases a test names (`databaseIds`), whatever their region: one of the environment as it
 * is, without asking the platform; another one when the registry lets a queue of `role` run on it.
 * Throws `TypeError` for an id neither knows; `caller` stands in its message.
 */
export async function namedDatabases(
  ids: readonly string[],
  caller: string,
  role: DbRole,
): Promise<ServedDatabase[]> {
  const configured = await localDispatchIds(undefined, 'admin');
  const beyond = ids.some((id) => !configured.includes(id));
  const listed = new Map(
    beyond ? (await queueDatabases({ role })).map((database) => [database.id, database.kind]) : [],
  );
  return ids.map((id) => {
    const kind = listed.get(id) ?? (configured.includes(id) ? 'shared' : undefined);
    if (kind) return { id, kind };
    throw new TypeError(`${caller}: no dispatch URL for tenant database "${id}"`);
  });
}

/** The kinds of worker that say on the platform which databases they serve. */
export type ServingKind = Extract<WorkerKind, 'worker' | 'staff'>;

/**
 * The platform's job cursor that holds the last `ServesNote` of a worker of `kind`. Each region's
 * deployment keeps its own (`regionCursor`): their workers serve different databases, and one note
 * would overwrite the other (finding TS6C-L2-4). Not to be asked for while `APP_REGION` is unfit.
 * `region`: the cursor of that region's deployment, for the staff process, which has none (default:
 * this process's own).
 */
export const servesCursor = (kind: ServingKind, region?: string): string =>
  regionCursor(`jobs.serves:${kind}`, region === undefined ? process.env : { APP_REGION: region });

/** What a worker says every `BEAT_MS` for all its databases at once (JSON in `servesCursor`). */
export interface ServesNote {
  /** The time it was written, by the clock of the worker (ISO 8601). */
  at: string;
  /** The worker's id, that of its heartbeats. */
  worker: string;
  /** The tenant databases it serves. */
  serves: string[];
}

/** The note a cursor holds; null when there is none or it is not one. */
export function parseServesNote(cursor: string | null): ServesNote | null {
  if (cursor === null) return null;
  let note: Partial<ServesNote> | null;
  try {
    note = JSON.parse(cursor) as Partial<ServesNote> | null;
  } catch {
    return null;
  }
  if (typeof note !== 'object' || note === null) return null;
  const { at, worker, serves } = note;
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null;
  if (typeof worker !== 'string' || !Array.isArray(serves)) return null;
  if (!serves.every((id) => typeof id === 'string')) return null;
  return { at, worker, serves };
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
  tenantRole: 'reach' | undefined,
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
    await runJob(job, {
      queue: view,
      role,
      ...(tenantRole ? { tenantRole } : {}),
      overlap,
      since,
    });
    const failed = failure as JobFailureInfo | null;
    if (failed) throw new JobFailure(failed.code, failed.message);
  };
}

/**
 * What a schedule pass may claim at `now` on a database that may sleep: every schedule in the scope
 * of `options`, but one with `mayWait` only when `mayWaitDue` allows it. For lanes and drain passes.
 */
export function claimableSchedules(
  options: ScheduleOptions,
  now: number,
  times: Omit<MayWaitTimes, 'claimedAt'>,
  claimedAt: (name: string) => number | null,
): ScheduleOptions {
  // Tenants without names: a test that runs no schedule at all.
  if (options.tenantIds !== undefined && options.scheduleNames === undefined) return options;
  const names = registeredSchedules()
    .filter((s) => options.scheduleNames?.includes(s.name) ?? true)
    .filter((s) => !s.mayWait || mayWaitDue(now, { ...times, claimedAt: claimedAt(s.name) }))
    .map((s) => s.name);
  return { ...options, scheduleNames: names };
}

/**
 * The queues of the client side and `dead`. A sleep stops every lane and pass of its kind, and the
 * cron route's two passes serve a part of these queues each, so each asks about all of them.
 */
const CLIENT_QUEUES = QUEUE_NAMES.filter((name) => name !== 'staff');

/** Who asks a database for its next work: the queues it serves and the schedules in its scope. */
export interface RestQuestion {
  /** A `worker` claims the schedules and takes the final failures of `dead`; `staff` does neither. */
  kind: ServingKind;
  /** What a `staff` asks about; a `worker` asks about all of `CLIENT_QUEUES`. */
  queues: readonly WorkQueueName[];
  schedules: ScheduleOptions;
}

/**
 * The one question before a sleep, at `at`: how long the database may rest and, when it may, how
 * many failures are open. The caller has read the database's touch just before (`SleepNote`).
 */
export async function askNextWork(
  queue: Queue,
  { kind, queues, schedules }: RestQuestion,
  at: number,
): Promise<{ decision: SleepDecision; openFailures: number }> {
  const { tenantIds } = schedules;
  const client = kind === 'worker';
  const next = await queue.nextWork({
    queues: client ? CLIENT_QUEUES : queues,
    schedules: client ? await wakingSchedules(queue.databaseId, schedules) : [],
    ...(tenantIds ? { tenantIds } : {}),
  });
  const decision = decideSleep(at, next);
  const openFailures = decision.sleep ? (await queue.failures.openCounts(tenantIds)).total : 0;
  return { decision, openFailures };
}

/** What `Lane.rest` answers: the lane's part of the note, and whether it still holds. */
export interface Rest {
  note: Omit<SleepNote, 'worker'>;
  /** False once there was activity after the question was asked. */
  holds(): boolean;
}

/** What every lane of one worker shares; the test seams are those of `StartWorkerOptions`. */
export interface LaneSettings {
  /** The worker's id: the key of its heartbeat row in every database. */
  id: string;
  startedAt: Date;
  role: Extract<DbRole, 'client' | 'admin'>;
  tenantRole?: 'reach';
  kind: Extract<WorkerKind, 'worker' | 'staff'>;
  queues: readonly WorkQueueName[];
  dispatch: boolean;
  build: string | null;
  /** How long running jobs may end when the lane closes. */
  graceMs: number;
  /** The pause before a database that could not be opened is tried again. */
  reopenMs: number;
  /** The pause before a database that is not reached from here is asked again. */
  offMs: number;
  /** The turn a lane waits for before it opens its database. */
  turn: () => Turn;
  /** Whether a database may be opened now; asked before every try. */
  mayOpen: (databaseId: string) => boolean;
  /**
   * Whether a dedicated database may sleep now (`sleepAllowed`); asked again each time. Never in a
   * client worker that does not dispatch: it would not see what its jobs write to the database.
   */
  maySleep: (databaseId: string) => boolean;
  /** Called when a lane is open: its first heartbeat has been written. */
  onOpened: (databaseId: string) => void;
  /** Called when an open lane found that its database is not reached any more: it is to be closed. */
  onOff: (databaseId: string) => void;
  /** The clock of idling, `mayWait` and sleeping, in milliseconds. */
  now: () => number;
  /** The pauses between two dispatch passes and between two claims of the due schedules. */
  dispatchEveryMs: number;
  scheduleEveryMs: number;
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
   * True while it takes jobs and its heartbeats land: a database this process has lost does not
   * count as served, so that a drain pass elsewhere tries it.
   */
  serves(): boolean;
  /** True while its last heartbeat failed because the database refused the password. */
  refused(): boolean;
  /** Tells the lane its database's `touched_at` as just read; one that differs is activity. */
  touched(touchedAt: number | null): void;
  /**
   * Asks the database for its next work, when it has been idle long enough and may sleep; to be
   * called right after `touched`. Null when it stays awake. Never rejects.
   */
  rest(): Promise<Rest | null>;
  /**
   * Closes the lane; it cannot be opened again. An opening under way ends first. Resolves, and
   * never rejects, once its queue is closed; safe to call again.
   */
  close(): Promise<void>;
}

/**
 * Starts the lane of one tenant database: opens it, and tries again until it is open. One of kind
 * `dedicated` holds one tenant, so its queue is opened with `oneTenant`. `lastTouch` is its
 * `touched_at` as last read before; without it the first one the lane is told is none that differs.
 */
export function startLane(
  database: ServedDatabase,
  settings: LaneSettings,
  lastTouch?: number | null,
): Lane {
  const databaseId = database.id;
  const { id, kind, role, tenantRole, dispatch, build, graceMs, startedAt, now } = settings;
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
  /** When the last heartbeat that landed was sent; null after one that failed. */
  let beatAt: number | null = null;
  /** Whether the last one failed because the database refused the password. */
  let refused = false;
  /** Whether this process did not reach the database when it was last asked (`tenantRole`). */
  let off = false;
  // Activity: when the last was, how many there were, and the jobs that run now.
  let activeAt = 0;
  let stirs = 0;
  let jobs = 0;
  let openedAt = 0;
  let touch = lastTouch;
  /** When a touch that differed was last seen; null when none was. */
  let touchSeenAt: number | null = null;
  /** When each schedule was last claimed by this lane. */
  const claimedAt = new Map<string, number>();
  /** Not to be asked for its next work before this time. */
  let askAt = 0;
  let turn: Turn | null = null;
  let tried: () => void = () => {};
  const triedOnce = new Promise<void>((resolve) => {
    tried = resolve;
  });

  const track = (work: Promise<unknown>): void => {
    running.add(work);
    const ended = () => running.delete(work);
    work.then(ended, ended);
  };

  const stir = (): void => {
    activeAt = now();
    stirs++;
  };
  const maySleep = (): boolean => database.kind === 'dedicated' && settings.maySleep(databaseId);

  /**
   * A job is activity from its start to its end. What it writes needs no touch where this lane
   * dispatches it; a job of the staff lane leaves its pointers and its last failure to the client's.
   */
  const counted =
    (handler: WorkHandler): WorkHandler =>
    async (job, signal) => {
      jobs++;
      stir();
      try {
        const run = () => handler(job, signal);
        await (kind === 'worker' && maySleep() ? withoutTouch(databaseId, run) : run());
      } catch (error) {
        if (kind === 'staff' && database.kind === 'dedicated' && job.lastAttempt) {
          void touchDatabase(databaseId, { role });
        }
        throw error;
      } finally {
        jobs--;
        stir();
      }
    };

  const scheduleOptions: ScheduleOptions = {
    ...(settings.tenantIds ? { tenantIds: settings.tenantIds } : {}),
    ...(settings.scheduleNames ? { scheduleNames: settings.scheduleNames } : {}),
  };

  /** What a schedule pass may claim now: on a database that may sleep, not every `mayWait` one. */
  const claimable = (): ScheduleOptions => {
    if (!maySleep()) return scheduleOptions;
    const times = { openedAt, touchedAt: touchSeenAt };
    return claimableSchedules(scheduleOptions, now(), times, (name) => claimedAt.get(name) ?? null);
  };

  /** Asks whether this process reaches the database; one line when it does not any more. */
  const reached = async (): Promise<boolean> => {
    if (!tenantRole) return true;
    const { role: as, why } = await tenantReach(databaseId);
    const was = off;
    off = as === 'off';
    if (off && !was) {
      console.warn(`worker.database_off ${JSON.stringify({ id, kind, databaseId, why })}`);
    }
    return !off;
  };

  const beat = async (queue: Queue, as: string | null): Promise<void> => {
    const at = Date.now();
    try {
      if (!(await reached())) {
        beatAt = null;
        if (!closing) settings.onOff(databaseId);
        return;
      }
      await queue.beat({ id, kind, queues, build: as, startedAt });
      beatAt = at;
      refused = false;
    } catch (error) {
      beatAt = null;
      refused = (error as { code?: unknown } | null)?.code === WRONG_PASSWORD;
      throw error;
    }
  };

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
  /**
   * Opens the queue, beats and takes jobs; a lane told to close meanwhile takes none. Null, without
   * a connection of the queue, when this process does not reach the database.
   */
  const openOnce = async (): Promise<Queue | null> => {
    if (!(await reached())) return null;
    const queue = await openQueue({
      databaseId,
      supervise: true,
      oneTenant: database.kind === 'dedicated',
      ...(settings.superviseIntervalSeconds === undefined
        ? {}
        : { superviseIntervalSeconds: settings.superviseIntervalSeconds }),
      ...(settings.schema === undefined ? {} : { schema: settings.schema }),
      ...(settings.tenantIds === undefined ? {} : { tenantIds: settings.tenantIds }),
    });
    try {
      // A scratch schema of a test has its queues already, with the test's short limits.
      if (settings.schema === undefined && !closing) await queue.ensureQueues();
      if (closing) return queue;
      // The first heartbeat comes before the first job.
      beaten = true;
      await beat(queue, build);
      // Builds are counted as the dispatcher counts them (with `tenantIds`, a test: this worker).
      const ids = settings.tenantIds ? [id] : undefined;
      const since = new Date(Date.now() + SINCE_SLACK_MS);
      const handler = counted(
        workHandler(queue, role, tenantRole, () => buildsOverlap(queue, ids, build), since),
      );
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
        ? { build, tenantIds: settings.tenantIds, workerIds: [id] }
        : { build };
      // A pass that found a full batch runs the next one at once.
      track(
        loop('dispatch', settings.dispatchEveryMs, async () => {
          const { claimed } = await dispatchOnce(queue, dispatchOptions);
          if (claimed > 0) stir();
          return claimed >= MAX_CLAIM;
        }),
      );
    }
    // A schedule is for a tenant job: the staff worker claims none.
    if (dispatch && role === 'client') {
      let synced = false;
      track(
        loop('schedules', settings.scheduleEveryMs, async () => {
          if (!synced) {
            await syncSchedules(queue, scheduleOptions);
            synced = true;
          }
          // The time before the claim: a touch seen while it is under way is one after it.
          const at = now();
          const { sent } = await runSchedules(queue, {
            ...claimable(),
            onClaimed: (names) => {
              for (const name of names) claimedAt.set(name, at);
            },
          });
          // Its jobs wait in the queue now.
          if (sent > 0) stir();
          return false;
        }),
      );
    }
    if (kind === 'worker') {
      track(
        loop('dead', DEAD_EVERY_MS, async () => {
          await consumeDead(queue, { role, ...(tenantRole ? { tenantRole } : {}) });
          return false;
        }),
      );
    }
  };

  /** Tries the database until it is open or the lane closes. */
  const openUntilOpen = async (): Promise<void> => {
    while (!closing) {
      let waitFor = settings.reopenMs;
      turn = settings.turn();
      await turn.mine;
      try {
        if (closing) return;
        if (settings.mayOpen(databaseId)) {
          open = await openOnce();
          if (open && !closing) {
            served = true;
            openedAt = now();
            stir();
            console.log(`worker.database_opened ${JSON.stringify({ id, databaseId })}`);
            run(open);
            settings.onOpened(databaseId);
          }
          if (open) return;
          waitFor = settings.offMs;
        }
      } catch (error) {
        // A database nobody wants any more needs no line about its opening.
        if (!closing) logError('worker.error', { step: 'open', databaseId }, error);
      } finally {
        turn.end();
        tried();
      }
      await pause(waitFor);
    }
  };
  const opening = openUntilOpen();

  /** The one question before a sleep; what it answers is read in this order (`Lane.rest`). */
  const ask = async (queue: Queue, at: number): Promise<Rest | null> => {
    const before = stirs;
    const idleSince = activeAt;
    const touchedAt = touch ?? null;
    const holds = () => stirs === before;
    const question = { kind, queues, schedules: scheduleOptions };
    const { decision, openFailures } = await askNextWork(queue, question, at);
    if (!decision.sleep) {
      askAt = decision.askAt;
      return null;
    }
    const { until, reason } = decision;
    return { note: { since: at, until, touchedAt, reason, idleSince, openFailures }, holds };
  };

  const rest = async (): Promise<Rest | null> => {
    const at = now();
    if (!open || closing || jobs > 0 || !maySleep()) return null;
    if (!mayAsk(at, activeAt) || at < askAt) return null;
    askAt = at + ASK_AGAIN_MS;
    try {
      return await answersWithin(REST_WAIT_MS, ask(open, at));
    } catch (error) {
      logError('worker.error', { step: 'sleep', databaseId }, error);
      return null;
    }
  };

  const close = async (): Promise<void> => {
    for (const timer of timers) clearInterval(timer);
    wake();
    turn?.leave();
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
    serves: () =>
      open !== null && !closing && beatAt !== null && Date.now() - beatAt < BEAT_LOST_MS,
    refused: () => open !== null && !closing && refused,
    touched(touchedAt) {
      if (touch !== undefined && touchedAt !== touch) {
        touchSeenAt = now();
        stir();
      }
      touch = touchedAt;
    },
    rest,
    close() {
      closing = true;
      closed ??= close();
      return closed;
    },
  };
}
