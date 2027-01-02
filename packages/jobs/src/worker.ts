// The worker loop (docs/design/part-02.md sections 2.5 to 2.7 and 4, "Processes"): a process that
// never stops. It keeps one lane (`lane.ts`) per tenant database of a list: the queue, the
// heartbeat, the jobs and the loops of that database. The list is `queueDatabases()`, the
// environment and the registry together (TS6CS08): those the deployment's region serves, as `admin`
// those of every region (docs/design/part-31.md 2.19). It is asked for again every 60 seconds (track
// TS6C): a new id gets a lane, an id that left loses it, and the other lanes never notice. At the
// start `main` alone is opened without it, by the control plane's deployment
// (`servesMainUnlisted`): only the registry knows whether another database of the environment is a
// restored copy, disabled, or of another region. A list that fails, or has not
// answered after 30 seconds, closes and opens nothing. Every 10 seconds the worker writes on the
// platform which databases it serves (`ServesNote`), for the drain pass.
//
// A worker lets an idle dedicated database sleep (TS6CS09a), once an operator allows it
// (`readSleepSwitch`): the client worker, and the staff worker on a note of its own (TS6CS09b).
// One loop, the watch, reads the registry's list and the switch every 10 seconds while there is a
// dedicated database. It tells each lane its database's touch, asks the idle ones for their next
// work, notes on the platform that one sleeps and closes its lane; and it opens the lane again
// when that work is due, after a new touch, or when the switch says so. A worker that starts finds
// the databases asleep that another worker, or the drain pass, put to sleep: it leaves them closed
// and takes over the watch (`meet`).
//
// On `stop()` every lane takes no new job, stops dispatching, leaves the live builds (a heartbeat
// without its build), lets the running jobs end for up to 25 seconds and closes its queue. A job
// cut off returns to the queue when it expires. A lost database connection is logged and tried
// again; it never ends the process.
import { appRegionProblem, type DbRole, listDatabases, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  assertDispatchConfigured,
  localDispatchIds,
  type QueueDatabase,
  queueDatabases,
  queueMayRunOn,
  servesMainUnlisted,
  type WorkerKind,
  type WorkQueueName,
} from '@erp/db/queue';
import {
  answersWithin,
  BEAT_LOST_MS,
  BEAT_MS,
  DISPATCH_EVERY_MS,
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
import { SCHEDULE_EVERY_MS } from './schedules.ts';
import {
  isAsleep,
  logSleep,
  logWake,
  readSleepState,
  readSleepSwitch,
  type SleepNote,
  type SleepReason,
  sleepAllowed,
  sleepsNow,
  wakeReason,
  writeSleepNote,
} from './sleep.ts';

/** How long a stopping worker lets its running jobs end (design section 4). */
export const STOP_GRACE_MS = 25_000;
/** How often the list of tenant databases is asked for again. */
export const DATABASES_EVERY_MS = 60_000;
/** How often the touches of the dedicated databases and the switch of sleeping are read. */
export const TOUCH_POLL_MS = 10_000;
/** After this long one such read counts as failed; the sleeping ones still wake by time. */
const TOUCH_WAIT_MS = 10_000;
/**
 * The database the control plane's deployment serves whatever the platform answers, unless its
 * registry row forbids it.
 */
const MAIN = 'main';
/** After this long a question to the platform counts as failed. */
const PLATFORM_WAIT_MS = 30_000;
/** How many lanes are opened at once, and after how long one that hangs counts no more. */
const OPEN_AT_ONCE = 8;
const OPEN_TURN_MS = 10_000;
/**
 * How long a start waits for the first list and its lanes, once `main` was tried, and how long a
 * database that is new waits for what the platform says about its sleep.
 */
const START_WAIT_MS = 5_000;
/** The pause before a queue that could not be opened is tried again. */
const REOPEN_MS = 5_000;
/** The pause before a database this process does not reach (`tenantRole`) is asked again. */
const OFF_MS = 60_000;
/** What `stop()` gives a lane beside the grace of its jobs; then it resolves without that lane. */
const STOP_SLACK_MS = 5_000;
const MAX_LOG_MESSAGE = 300;

export interface StartWorkerOptions {
  /** The database role the jobs run in; with `tenantRole` that of the platform only. */
  role: Extract<DbRole, 'client' | 'admin'>;
  /**
   * `reach` (the staff side): the jobs open their tenants by the reach of each database
   * (`withTickReach` of `@erp/db`). Of a database this process does not reach no job is taken, and
   * it gets no heartbeat.
   */
  tenantRole?: 'reach';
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
   * Test seam: the ids of the tenant databases to serve, asked for at the start and every
   * `DATABASES_EVERY_MS` after (default: `queueDatabases()`, with `main` opened before the first
   * answer where `servesMainUnlisted`). An answer that rejects, or does not come within 30
   * seconds, changes nothing. An id has no kind here, so it is opened as a shared database.
   */
  databases?: () => Promise<readonly string[]>;
  /**
   * Test seam: a fixed list of tenant databases of the environment or the registry, whatever their
   * region, never asked for again (not with `databases`). A scratch `schema` exists in one database
   * only, so a test that passes `schema` names that database.
   */
  databaseIds?: readonly string[];
  /** Test seam: the pause between two looks at `databases` (default `DATABASES_EVERY_MS`). */
  refreshMs?: number;
  /** Test seam: the pause before a database that could not be opened is tried again (5000). */
  reopenMs?: number;
  /** Test seam: the pause before a database that is not reached is asked again (60000). */
  offMs?: number;
  /**
   * Test seam: whether the worker says on the platform which databases it serves (`ServesNote`).
   * Default true, but false with `tenantIds` or `schema`: such a worker serves only a part of a
   * database. The same for its notes about the databases it put to sleep (`SleepNote`).
   */
  serves?: boolean;
  /** Test seam: the clock idling and sleeping are counted by, in ms (default `Date.now`). */
  now?: () => number;
  /** Test seam: the pause between two looks at the touches (default `TOUCH_POLL_MS`). */
  touchPollMs?: number;
  /** Test seam: the pause between two dispatch passes (default `DISPATCH_EVERY_MS`). */
  dispatchEveryMs?: number;
  /** Test seam: the pause between two claims of the due schedules (default `SCHEDULE_EVERY_MS`). */
  scheduleEveryMs?: number;
}

/** A running worker. `stop()` resolves once its queues are closed; it is safe to call again. */
export interface WorkerHandle {
  /** The id of its `jobs.workers` rows. */
  id: string;
  stop(): Promise<void>;
}

/** A database as the worker's list names it; a list of a test knows no touch. */
type ListedDatabase = ServedDatabase & Partial<Pick<QueueDatabase, 'touchedAt'>>;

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

/** How long a stray error waits for its report. */
const STRAY_REPORT_MS = 2_000;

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
  await settleReports(STRAY_REPORT_MS);
}

/**
 * Starts the worker loop in this process, on the tenant databases the deployment's region serves
 * (as `admin`: on all of them). Resolves once every tenant database of the list was
 * tried once, but does not wait for a slow platform: 5 seconds after `main` was tried it resolves
 * all the same. A database that could not be reached is tried again every 5 seconds, a list that
 * could not be read likewise until it was read once: until then only what is known to be the
 * deployment's own is open (`main`; in a regional one nothing). Throws `DbEnvError` (from
 * `assertDispatchConfigured`) when the queue's connection URL is not set, and `TypeError` for an id
 * of `databaseIds` nobody knows. A regional deployment passes without the URL: with no database of
 * its region yet the worker waits, and opens one within 60 seconds of its entry in the registry.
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
  const fixed =
    options.databaseIds && (await namedDatabases(options.databaseIds, 'startWorker', role));
  const { databases } = options;
  const list = databases
    ? async (): Promise<ListedDatabase[]> =>
        (await databases()).map((databaseId) => ({ id: databaseId, kind: 'shared' }))
    : // Never the answer to an earlier look, which the 60 seconds of the cache would allow: a new
      // database would then wait for two looks.
      () => queueDatabases({ maxAgeMs: 0, role });
  const id = newId();
  const now = options.now ?? Date.now;
  const touchPollMs = options.touchPollMs ?? TOUCH_POLL_MS;
  /** The dedicated databases the switch allows to sleep, as the watch last read it. */
  let sleepers = new Set<string>();
  /** The sleeping databases, by id: none of them is in `wanted`. */
  const asleep = new Map<string, { database: ServedDatabase; note: SleepNote }>();
  /** Woken but not open yet: they were served until they slept, so a failed look stops none. */
  const woken = new Set<string>();
  /** Whether the last look at the list failed: then nothing but `main` is opened. */
  let lookFailed = false;
  const settings: LaneSettings = {
    id,
    startedAt: new Date(),
    role,
    ...(options.tenantRole ? { tenantRole: options.tenantRole } : {}),
    kind,
    queues,
    dispatch,
    build,
    graceMs,
    reopenMs,
    offMs: options.offMs ?? OFF_MS,
    turn: turns(OPEN_AT_ONCE, OPEN_TURN_MS),
    // A database that is not open yet may have been retired since the last list that answered.
    mayOpen: (databaseId) => !lookFailed || databaseId === MAIN || woken.has(databaseId),
    maySleep: (databaseId) => sleepers.has(databaseId),
    onOpened: (databaseId) => {
      woken.delete(databaseId);
      if (noted.has(databaseId)) void clearNote(databaseId);
    },
    // A new lane, which opens once the database is reached again.
    onOff: (databaseId) => {
      const database = wanted.get(databaseId);
      if (!database) return;
      void closeLane(databaseId);
      openLane(database);
    },
    now,
    dispatchEveryMs: options.dispatchEveryMs ?? DISPATCH_EVERY_MS,
    scheduleEveryMs: options.scheduleEveryMs ?? SCHEDULE_EVERY_MS,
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

  /** The `touched_at` of each database as last read. */
  const touches = new Map<string, number | null>();
  /** Gives a database its lane; one whose lane still closes gets a new one after the close. */
  const openLane = (database: ServedDatabase): void => {
    if (stopping) return;
    const databaseId = database.id;
    wanted.set(databaseId, database);
    if (lanes.has(databaseId)) return;
    lanes.set(databaseId, startLane(database, settings, touches.get(databaseId)));
  };

  /** Closes the lane of a database. Resolves once it is closed; never rejects. */
  const closeLane = async (databaseId: string): Promise<void> => {
    wanted.delete(databaseId);
    woken.delete(databaseId);
    const lane = lanes.get(databaseId);
    if (!lane) return;
    await lane.close();
    if (lanes.get(databaseId) === lane) lanes.delete(databaseId);
    // It came back meanwhile.
    const again = wanted.get(databaseId);
    if (again) openLane(again);
  };

  // With an unfit APP_REGION it serves nothing, and the name of its note would hold that value.
  const says =
    appRegionProblem() === null &&
    (options.serves ?? (options.tenantIds === undefined && options.schema === undefined));
  /** The databases with a note on the platform that is this worker's to clear, or perhaps with one. */
  const noted = new Set<string>();
  /** When the watch last read the platform, by the clock of the heartbeats. */
  let watchedAt: number | null = null;
  /** Whether this worker has a watch, so may let a database sleep. */
  const watches = kind === 'staff' || (role === 'client' && dispatch);
  /** The dedicated databases whose note was looked at: from then on this worker knows better. */
  const met = new Set<string>();
  /**
   * A dedicated database that is new to this worker. One that sleeps by its note stays closed, and
   * this worker watches it from now on; any other is opened, and what stands in its note is cleared
   * once it is open, whoever wrote it. What cannot be read means awake.
   */
  const meet = async (database: ListedDatabase): Promise<void> => {
    const { id: databaseId, kind: is, touchedAt = null } = database;
    met.add(databaseId);
    let note: SleepNote | null = null;
    try {
      const [allowed, state] = await answersWithin(
        START_WAIT_MS,
        Promise.all([readSleepSwitch(role), readSleepState(kind, databaseId, role)]),
      );
      if (!state.empty) noted.add(databaseId);
      if (sleepsNow({ id: databaseId, kind: is, touchedAt }, allowed, state.note, now())) {
        note = state.note;
      }
    } catch (error) {
      noted.add(databaseId);
      logError('worker.error', { step: 'sleep', databaseId }, error);
    }
    if (stopping) return;
    if (!note) return openLane({ id: databaseId, kind: is });
    // The list with its touch has just been read.
    watchedAt = Date.now();
    const own = { ...note, worker: id };
    asleep.set(databaseId, { database: { id: databaseId, kind: is }, note: own });
    logSleep(kind, databaseId, own);
    // The database sleeps all the same when this fails: the note there is stays as it was.
    await answersWithin(START_WAIT_MS, writeSleepNote(kind, databaseId, own, role)).catch((error) =>
      logError('worker.error', { step: 'sleep', databaseId }, error),
    );
  };

  /**
   * Asks for the list once and starts what it changes. It waits for no lane, only for the notes
   * about the dedicated databases that are new to it.
   */
  const refresh = async (): Promise<boolean> => {
    let found: Map<string, ListedDatabase>;
    try {
      const answer = await answersWithin(PLATFORM_WAIT_MS, list());
      // `openQueue` knows an id in lower case: two spellings are one database, so one lane.
      found = new Map(
        answer.map((entry) => [entry.id.toLowerCase(), { ...entry, id: entry.id.toLowerCase() }]),
      );
    } catch (error) {
      lookFailed = true;
      if (!stopping) logError('worker.error', { step: 'databases' }, error);
      return false;
    }
    lookFailed = false;
    // Every id with a dispatch URL, whatever its region: the environment alone answers that.
    const fromEnvironment = new Set(await localDispatchIds(undefined, 'admin'));
    if (stopping) return true;
    for (const [databaseId, database] of [...wanted]) {
      if (!found.has(databaseId)) {
        void closeLane(databaseId);
      } else if (lanes.get(databaseId)?.refused() && !fromEnvironment.has(databaseId)) {
        // The password was changed: only a new opening reads the credential of the registry again.
        // A variable cannot change while this process runs, so there it would change nothing.
        void closeLane(databaseId);
        openLane(database);
      }
    }
    // A sleeping one that left the list stays closed; one that is in it is the watch's to wake.
    for (const databaseId of [...asleep.keys()]) {
      if (!found.has(databaseId)) asleep.delete(databaseId);
    }
    const unmet: ListedDatabase[] = [];
    for (const database of found.values()) {
      const { id: databaseId, kind: is, touchedAt } = database;
      if (asleep.has(databaseId)) continue;
      // From here on the watch reads it.
      if (!touches.has(databaseId) && touchedAt !== undefined) {
        touches.set(databaseId, touchedAt?.getTime() ?? null);
      }
      const known = met.has(databaseId) || lanes.has(databaseId);
      if (is === 'dedicated' && watches && says && !known) unmet.push(database);
      else openLane({ id: databaseId, kind: is });
    }
    await Promise.all(unmet.map(meet));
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

  /** The databases being asked or put to sleep now. */
  const dozing = new Set<string>();

  /** Clears the note about a database that is awake again. A failure is tried again by the watch. */
  const clearNote = async (databaseId: string): Promise<void> => {
    try {
      await answersWithin(PLATFORM_WAIT_MS, writeSleepNote(kind, databaseId, null, role));
      noted.delete(databaseId);
    } catch (error) {
      logError('worker.error', { step: 'sleep', databaseId }, error);
    }
  };

  /** Asks an idle lane once, and puts its database to sleep when the answer allows it. */
  const fallAsleep = async (lane: Lane): Promise<void> => {
    const { databaseId } = lane;
    if (dozing.has(databaseId)) return;
    dozing.add(databaseId);
    try {
      const rest = await lane.rest();
      if (!rest) return;
      const note: SleepNote = { worker: id, ...rest.note };
      if (says) {
        noted.add(databaseId);
        await answersWithin(PLATFORM_WAIT_MS, writeSleepNote(kind, databaseId, note, role));
      }
      const database = lanes.get(databaseId) === lane ? wanted.get(databaseId) : undefined;
      if (stopping || !database || !sleepers.has(databaseId) || !rest.holds()) {
        // Something happened while the note was written.
        if (says) await clearNote(databaseId);
        return;
      }
      const sleep = { database, note };
      asleep.set(databaseId, sleep);
      logSleep(kind, databaseId, note);
      await closeLane(databaseId);
      // The last pass of the lane took work that nobody has run yet.
      if (!rest.holds() && asleep.get(databaseId) === sleep) wakeLane(databaseId, 'due');
    } catch (error) {
      // Without its note no database sleeps.
      logError('worker.error', { step: 'sleep', databaseId }, error);
    } finally {
      dozing.delete(databaseId);
    }
  };

  /** Ends the sleep of a database: its lane opens as after any close. */
  const wakeLane = (databaseId: string, reason: SleepReason | 'touched' | 'off'): void => {
    const sleep = asleep.get(databaseId);
    if (!sleep || stopping) return;
    asleep.delete(databaseId);
    logWake(kind, databaseId, reason);
    woken.add(databaseId);
    openLane(sleep.database);
  };

  /** Wakes the sleeping databases whose time has come, or that were touched since. */
  const wakeDue = (): void => {
    for (const [databaseId, { database, note }] of asleep) {
      const touchedAt = touches.get(databaseId) ?? null;
      const at = now();
      // The last case: this machine's clock was set back, so its times say nothing any more.
      const reason =
        wakeReason(at, note, touchedAt) ??
        (isAsleep(note, { kind: database.kind, touchedAt, now: at }) ? null : 'check');
      if (reason) wakeLane(databaseId, reason);
    }
  };

  /** One look at the touches and the switch, for all dedicated databases at once. */
  const look = async (): Promise<void> => {
    const [listed, allowed] = await answersWithin(
      TOUCH_WAIT_MS,
      Promise.all([listDatabases({ role, maxAgeMs: 0 }), readSleepSwitch(role)]),
    );
    if (stopping) return;
    watchedAt = Date.now();
    const served = new Map(
      listed.filter(queueMayRunOn).map((entry) => [entry.id.toLowerCase(), entry]),
    );
    sleepers = new Set([...served].filter(([, e]) => sleepAllowed(e, allowed)).map(([key]) => key));
    for (const [databaseId, { touchedAt }] of served) {
      touches.set(databaseId, touchedAt?.getTime() ?? null);
    }
    for (const [databaseId, { database }] of asleep) {
      const entry = served.get(databaseId);
      // Out of service: it stays closed. Back in service, the next look at the list opens it.
      if (!entry) asleep.delete(databaseId);
      else if (!sleepers.has(databaseId)) {
        database.kind = entry.kind;
        wakeLane(databaseId, 'off');
      }
    }
    for (const lane of lanes.values()) {
      const touchedAt = touches.get(lane.databaseId);
      if (!served.has(lane.databaseId) || touchedAt === undefined) continue;
      lane.touched(touchedAt);
      // One whose note could not be cleared yet is not asked: a new note comes after the clearing.
      if (noted.has(lane.databaseId) && !dozing.has(lane.databaseId)) {
        if (lane.isOpen()) void clearNote(lane.databaseId);
      } else void fallAsleep(lane);
    }
  };

  /** Looks every `touchPollMs`, and at the time a sleeping database is due. Nobody waits for it. */
  const watch = async (): Promise<void> => {
    let lookedAt = Number.NEGATIVE_INFINITY;
    while (!stopping) {
      const since = Date.now() - lookedAt;
      if (since >= touchPollMs || since < 0) {
        lookedAt = Date.now();
        const dedicated = [...wanted.values()].some((database) => database.kind === 'dedicated');
        if (dedicated || asleep.size > 0) {
          await look().catch((error) => {
            if (!stopping) logError('worker.error', { step: 'watch' }, error);
          });
        }
      }
      wakeDue();
      const dueIn = Math.min(...[...asleep.values()].map(({ note }) => note.until - now()));
      const lookIn = touchPollMs - Math.max(0, Date.now() - lookedAt);
      await pause(Math.max(0, Math.min(lookIn, dueIn)));
    }
  };

  let saying: Promise<void> | null = null;
  /** Says which databases this worker serves: one write for all, never two at once. */
  const say = (): void => {
    if (!says || saying || stopping) return;
    const serves = [...lanes.values()].filter((l) => l.serves()).map((l) => l.databaseId);
    // A sleeping one is served by the watch, while that can see its touches.
    if (watchedAt !== null && Date.now() - watchedAt < BEAT_LOST_MS) serves.push(...asleep.keys());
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
    if (!databases && servesMainUnlisted(undefined, role)) openLane({ id: MAIN, kind: 'shared' });
    const first = refresh();
    void first.then(refreshLoop);
    // Without the registry's list as its source the start waits for what the test gave it.
    if (!databases) await allTried();
    const rest = first.then(allTried);
    if (databases) await rest;
    else await settlesWithin(START_WAIT_MS, rest);
  }

  const openIds = [...lanes.values()].filter((l) => l.isOpen()).map((l) => l.databaseId);
  if (watches) void watch();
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
 * An output that takes nothing any more: nobody reads it (`EPIPE`), or its disk is full. What is written
 * is lost, and there is nowhere to say so; the worker goes on with its jobs.
 */
const outputLost = (): void => {};

/**
 * Process wiring of a worker entry: `SIGTERM` or `SIGINT` stops the worker and exits 0 (1 when
 * the stop failed). An unhandled rejection is logged (and reported) instead of ending the process.
 * An uncaught exception ends it with exit code 1, as Node does, but with the worker's own line in
 * place of Node's print of the error: both lines hold the error's code and no text of it
 * (`logStray`). It stops claiming first; with a reporter it waits up to 2 s for the report.
 *
 * An error of the process's own output is nobody's exception. Node's console takes most of them, not
 * all: one that came through would be written to the same output, fail again and so on, and the timers
 * that end the wait would never have their turn.
 */
export function stopOnSignal(worker: WorkerHandle): void {
  for (const output of [process.stdout, process.stderr]) {
    if (!output.listeners('error').includes(outputLost)) output.on('error', outputLost);
  }
  /** When the first uncaught exception came. */
  let endingSince: number | null = null;
  process.on('unhandledRejection', (error) => {
    void reportStray('unhandled', error, worker.id).catch(() => {});
  });
  process.on('uncaughtException', (error) => {
    endingSince ??= performance.now();
    // Exceptions that follow one another without a pause leave no turn to the timer of the wait. This
    // one gets no line: those before it have theirs, and the end comes first.
    if (performance.now() - endingSince > STRAY_REPORT_MS) return process.exit(1);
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
