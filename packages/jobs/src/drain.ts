// The stand-in for the missing worker host, "drain mode" (docs/design/part-02.md sections 2.7 and
// 4, "Processes"): the every-minute cron route runs one bounded pass of the worker's job when no
// worker has shown a heartbeat for 30 seconds. The databases are those a worker serves
// (`queueDatabases()`, TS6CS08): of the deployment's region, as `admin` of every one. A worker says on the platform which databases it serves
// (`ServesNote`, lane.ts): while that is fresh the pass leaves them alone without a connection, so
// it costs their hosts nothing. Per other tenant database the pass opens a queue, beats as kind
// `drain`, runs one supervise pass (pg-boss returns expired jobs only there), dispatches once (when
// asked), then fetches and runs one job at a time with `runJob` while at least `minStartMs` (3
// seconds) of the budget are left (a client pass with dispatch syncs and claims its schedules
// first), takes the final failures of `dead` (client only) and closes the queue. With `tenantRole:
// 'reach'` (track T12H) a database this process does not reach is left alone before its queue is
// opened, and once more before each fetch. It never uses pg-boss's `work` loop: `fetch` and the
// queue's exclusive keys decide which pass runs a job, so two overlapping passes never run one job
// twice.
//
// A dedicated database that is asleep (`sleepsNow`, sleep.ts) is left alone too, whoever put it to
// sleep: the note of a worker that died counts until its time or the next touch. Where an operator
// allows sleeping, the passes put an idle database to sleep themselves (TS6CS09b, `restOf`), by
// the rule of a lane (lane.ts). A pass is over in seconds and the next one may be another process,
// so what a lane keeps in memory stands on the platform between them (`DrainWatch`). What cannot be
// read means awake: such a pass runs as if there were no sleep, and writes nothing.
import {
  appRegion,
  appRegionProblem,
  type DatabaseEntry,
  type DbRole,
  listDatabases,
  platformApi,
  tenantReach,
  touchDatabase,
  withoutTouch,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  assertDispatchConfigured,
  openQueue,
  type Queue,
  queueDatabases,
  servesMainUnlisted,
  type WorkerKind,
  type WorkQueueName,
} from '@erp/db/queue';
import { consumeDead } from './dead.ts';
import { buildsOverlap, dispatchOnce } from './dispatch.ts';
import {
  answersWithin,
  askNextWork,
  claimableSchedules,
  namedDatabases,
  parseServesNote,
  type ServedDatabase,
  type ServesNote,
  servesCursor,
  settlesWithin,
} from './lane.ts';
import { scrubMessage } from './registry.ts';
import { RUN_LIMIT_MS, runJob } from './run.ts';
import { runSchedules, type ScheduleOptions, syncSchedules } from './schedules.ts';
import {
  CLOCK_SLACK_MS,
  type DrainWatch,
  IDLE_AFTER_MS,
  logSleep,
  logWake,
  mayAsk,
  readSleepState,
  readSleepSwitch,
  type SleepNote,
  type SleepState,
  type SleepSwitch,
  sleepAllowed,
  sleepsNow,
  wakeReason,
  writeSleepNote,
} from './sleep.ts';

/** A heartbeat of a `worker` (or `staff`) younger than this keeps the drain away (seconds). */
export const DRAIN_LIVE_SECONDS = 30;
/** A job starts only while at least this much of the budget is left (milliseconds). */
export const DRAIN_MIN_START_MS = 3_000;
/** The part of what is left of the budget that the questions of `among` may take in a pass. */
const ASK_PART = 1 / 4;
/** The time of a worker's note may be this far ahead of this machine's clock (milliseconds). */
const NOTE_AHEAD_MS = 60_000;
/** After this long the platform's answer about a note is not waited for. */
const NOTE_WAIT_MS = 3_000;
/** After this long the questions before a sleep are not waited for. */
const REST_WAIT_MS = 5_000;
const MINUTE_MS = 60_000;
const CLOSE_MS = 1_000;
/** One database may take this long to open, and at most half of the time that is left. */
const OPEN_WAIT_MS = 5_000;
/** With this long to open, a database is begun whatever the openings before it took. */
const OPEN_TRY_MS = 1_000;
/** What an opened database gets beside the time that is left: then it counts as hanging. */
const PASS_SLACK_MS = 2_000;
const MAX_LOG_MESSAGE = 300;

export interface DrainOptions {
  /** The time the pass may use, in milliseconds; a running job is cut off when it ends. */
  budgetMs: number;
  /**
   * A job starts only while at least this much of the budget is left, in milliseconds (default
   * `DRAIN_MIN_START_MS`): a queue whose jobs need longer names it, so none is cut off.
   */
  minStartMs?: number;
  /** The database role the jobs run in; with `tenantRole` that of the platform only. */
  role: Extract<DbRole, 'client' | 'admin'>;
  /**
   * `reach` (the staff side): the jobs open their tenants by the reach of each database
   * (`withTickReach` of `@erp/db`). One this process does not reach is left alone: no job is taken
   * and no heartbeat written there, and the answer names it (`unreached`).
   */
  tenantRole?: 'reach';
  /** The kind of worker whose heartbeat keeps the drain away. */
  kind: Extract<WorkerKind, 'worker' | 'staff'>;
  /** The queues whose jobs this pass runs. */
  queues: readonly WorkQueueName[];
  /** Runs one dispatch pass first (the client only). */
  dispatch: boolean;
  /** The build this process runs, written into the drain heartbeat. */
  build?: string | null;
  /**
   * Test seam: the time the heartbeat window ends at (default: the database's now), and the time
   * the notes of workers and of sleeping databases and the last list are judged by, idling and
   * sleeping counted by (default: this machine's).
   */
  now?: Date;
  /** Test seam: look only at the heartbeat rows and notes of these workers ([] looks at none). */
  workerIds?: readonly string[];
  /** Test seam: a scratch pg-boss schema; its queues were created by the test. */
  schema?: string;
  /**
   * Test seam: the tenant databases to drain, of the environment or the registry (default:
   * `queueDatabases()`: those the deployment's region serves, for the role `admin` those of every
   * region). A scratch `schema` exists in one database only, so a test that passes `schema` names
   * that database.
   */
  databaseIds?: readonly string[];
  /**
   * Test seam: dispatch only the pointers of these tenants, and queue scheduled jobs only for
   * them (tests share one database). With `tenantIds` and no `scheduleNames` no schedule runs.
   * The queue is opened scoped to them (TS10AS16): the pass expires, fetches, runs and takes the
   * dead jobs of these tenants only, and runs none of pg-boss's queue-wide maintenance.
   */
  tenantIds?: readonly string[];
  /** Sync and claim only these of the registered schedules (with `dispatch`, client only). */
  scheduleNames?: readonly string[];
  /** Test seam: pg-boss's supervise interval in seconds (default 10). */
  superviseIntervalSeconds?: number;
  /**
   * Test seam: whether the pass writes the note about a dedicated database, and so may put it to
   * sleep. Default true, but false with `tenantIds` or `schema`: such a pass serves only a part of
   * a database.
   */
  serves?: boolean;
}

/** What a drain did, summed over its databases. `ran` is false when every database was skipped. */
export interface DrainResult {
  ran: boolean;
  /** Queue jobs sent by the dispatch pass. */
  dispatched: number;
  /** Jobs fetched and run. */
  jobs: number;
  /** Of those, the runs that failed (a cut-off run included). */
  failed: number;
  /** The time the whole drain took, in milliseconds. */
  ms: number;
  /** With `tenantRole`: the databases this process does not reach; absent when there is none. */
  unreached?: string[];
}

// One heartbeat row per process, so a cron call every minute does not add a row every minute.
let drainId: string | undefined;
const drainStartedAt = new Date();

/** One JSON line on stderr; only a code and a scrubbed, shortened message of an error. */
function logError(fields: Record<string, unknown>, error: unknown): void {
  const e = error as { code?: unknown; message?: unknown } | null | undefined;
  let message: string;
  try {
    message = scrubMessage(String(e?.message ?? error)).slice(0, MAX_LOG_MESSAGE);
  } catch {
    message = 'error message withheld (the scrubber failed)';
  }
  console.error(
    `drain.error ${JSON.stringify({
      ...fields,
      code: typeof e?.code === 'string' ? e.code : undefined,
      message,
    })}`,
  );
}

/** Whether a worker's note was written so lately, by the clock `now`, that its worker is alive. */
export function servesNoteFresh(note: ServesNote, now: number): boolean {
  const ageMs = now - Date.parse(note.at);
  return ageMs < DRAIN_LIVE_SECONDS * 1000 && ageMs >= -NOTE_AHEAD_MS;
}

/**
 * The databases a worker of the kind says it serves; none when its note is missing, unreadable, not
 * fresh, or not one of `workerIds`: then each database is asked for a heartbeat, as without a note.
 * An error is not logged: the platform is asked for the list next, and that one is.
 */
async function servedByWorker(options: DrainOptions): Promise<ReadonlySet<string>> {
  const { kind, role, workerIds } = options;
  // The name of the note holds the region (`servesCursor`).
  if (workerIds?.length === 0 || appRegionProblem() !== null) return new Set();
  const read = async () => platformApi(role).job_cursor_get(servesCursor(kind));
  const cursor = await answersWithin(NOTE_WAIT_MS, read()).catch(() => null);
  const note = parseServesNote(cursor);
  if (!note || (workerIds && !workerIds.includes(note.worker))) return new Set();
  if (!servesNoteFresh(note, options.now?.getTime() ?? Date.now())) return new Set();
  return new Set(note.serves);
}

const divisor = (a: number, b: number): number => (b === 0 ? a : divisor(b, a % b));

/**
 * Which of `n` databases the pass of a minute begins with. The step from one minute to the next is
 * about 0.618 of the list and has no common divisor with its length: each database is the first
 * once in `n` minutes, and passes that reach only a part of a long list spread over all of it. With
 * a step of one, a list of 300 of which a pass reaches 40 left a database alone for over 4 hours;
 * with this one it is some 20 minutes.
 */
export function firstDatabase(minute: number, n: number): number {
  if (n <= 1) return 0;
  let step = Math.max(1, Math.round(n * 0.618));
  while (divisor(n, step) !== 1) step++;
  return ((minute % n) * step) % n;
}

/** A queue did not open within the time it was given (code `TIMEOUT`). */
class OpeningTimeout extends Error {
  readonly code = 'TIMEOUT';
}

/**
 * Opens a queue within `ms`, else `OpeningTimeout`; one that opens later is closed again. An error
 * of the opening itself is thrown as it is.
 */
async function openWithin(ms: number, options: Parameters<typeof openQueue>[0]): Promise<Queue> {
  const opening = openQueue(options);
  if (await settlesWithin(ms, opening)) return opening;
  opening.then((queue) => queue.close({ timeoutMs: CLOSE_MS })).catch(() => {});
  throw new OpeningTimeout(`no answer within ${ms} ms`);
}

/** How old the last list may be that a pass serves when a new one cannot be read. */
export const LAST_LIST_MAX_AGE_MS = 15 * MINUTE_MS;

/**
 * The last list of databases this process read and when, per region and role (that of `admin` knows
 * no region): one read for another region is never the answer when a list fails.
 */
const lastLists = new Map<string, { list: readonly ServedDatabase[]; at: number }>();

/** Forgets the lists, as a process that has just started (tests; `@erp/jobs/testing`). */
export function forgetLastLists(): void {
  lastLists.clear();
}

/**
 * The databases a worker of this deployment serves. When the platform does not answer within
 * `waitMs`, or refuses, one `drain.error` line and what is known to be its own: the last list this
 * process read, while that is younger than `LAST_LIST_MAX_AGE_MS` (a database may have been emptied
 * and retired since), or `main` alone, in a regional deployment none. Whose another database of the
 * environment is, and whether it may be served, only the registry knows.
 */
async function databasesToServe(
  { kind, role, now }: DrainOptions,
  waitMs: number,
): Promise<readonly ServedDatabase[]> {
  const key = `${appRegion()}:${role}`;
  const at = now?.getTime() ?? Date.now();
  try {
    const list = await answersWithin(waitMs, queueDatabases({ role }));
    lastLists.set(key, { list, at });
    return list;
  } catch (error) {
    logError({ kind, step: 'databases' }, error);
    const last = lastLists.get(key);
    // A clock that was set back by more counts as too old as well.
    if (last && Math.abs(at - last.at) < LAST_LIST_MAX_AGE_MS) return last.list;
    return servesMainUnlisted(undefined, role) ? [{ id: 'main', kind: 'shared' }] : [];
  }
}

/** The dedicated databases of the registry by id. */
type Dedicated = ReadonlyMap<string, DatabaseEntry>;

/** Reads them with their touches as of now, never from an earlier answer. */
async function readDedicated(role: DbRole): Promise<Dedicated> {
  const listed = await answersWithin(NOTE_WAIT_MS, listDatabases({ role, maxAgeMs: 0 }));
  return new Map(listed.filter((d) => d.kind === 'dedicated').map((d) => [d.id, d]));
}

/** What the operator allows, and the databases that may sleep by it (none while it is off). */
interface SleepRules {
  allowed: SleepSwitch;
  dedicated: Dedicated;
}

/** The rules of one pass; null when the platform does not answer. */
async function sleepRules(options: DrainOptions): Promise<SleepRules | null> {
  const { role, kind } = options;
  try {
    const allowed = await answersWithin(NOTE_WAIT_MS, readSleepSwitch(role));
    return { allowed, dedicated: allowed.all === 'on' ? await readDedicated(role) : new Map() };
  } catch (error) {
    logError({ kind, step: 'sleep' }, error);
    return null;
  }
}

/** Whether a worker of the kind has shown a heartbeat on the database just now. */
const liveWorker = (queue: Queue, { kind, now, workerIds }: DrainOptions): Promise<boolean> =>
  queue.liveWorker(kind, DRAIN_LIVE_SECONDS, {
    ...(now ? { now } : {}),
    ...(workerIds ? { ids: workerIds } : {}),
  });

/** One dedicated database in a pass. */
interface DrainRest {
  readonly asleep: boolean;
  /** The pass serves the database, no worker does: a sleep that is over ends here. */
  begin(): void;
  /** True when what the jobs of this pass write needs no touch: this pass or the next sees it. */
  quiet(): boolean;
  /** Something happened: a claimed pointer, a job, or a scheduled job that was sent. */
  stir(): void;
  /** What the pass may claim of its schedules; the claims are remembered. */
  schedules(): ScheduleOptions;
  /**
   * The end of a pass (`queue` null: it ended with an error). Puts the database to sleep when it has
   * been idle for long enough and its next work is far away, else writes down what the next pass
   * has to know. Never rejects.
   */
  end(queue: Queue | null, leftMs: number): Promise<void>;
}

/**
 * What the platform says about the sleep of a dedicated database, and what the pass has to do about
 * it; null when its note cannot be read. Where sleeping is not allowed, or the pass serves only a
 * part of the database, the pass runs as if there were no sleep.
 */
async function restOf(
  databaseId: string,
  rules: SleepRules,
  scope: ScheduleOptions,
  id: string,
  options: DrainOptions,
): Promise<DrainRest | null> {
  const { kind, role, workerIds } = options;
  const now = () => options.now?.getTime() ?? Date.now();
  const says = options.serves ?? (options.tenantIds === undefined && options.schema === undefined);
  const failed = (error: unknown) => logError({ kind, databaseId, step: 'sleep' }, error);
  let state: SleepState;
  try {
    state = await answersWithin(NOTE_WAIT_MS, readSleepState(kind, databaseId, role));
  } catch (error) {
    failed(error);
    return null;
  }
  const by = (state.note ?? state.watch)?.worker;
  if (workerIds && !(by !== undefined && workerIds.includes(by))) {
    state = { note: null, watch: null, empty: true };
  }
  const database = rules.dedicated.get(databaseId);
  const touchedAt = database?.touchedAt?.getTime() ?? null;
  const allowed = database !== undefined && sleepAllowed(database, rules.allowed);
  const asleep = database !== undefined && sleepsNow(database, rules.allowed, state.note, now());
  let begun = false;
  let stirred = false;
  /** Null until the pass begins, and in a pass that lets nothing sleep. */
  let watch: DrainWatch | null = null;

  /** Notes the touch as just read; one that differs is activity. */
  const touched = (to: DrainWatch, at: number, read: number | null): boolean => {
    if (to.touchedAt === read) return false;
    to.touchedAt = read;
    to.touchSeenAt = at;
    stirred = true;
    return true;
  };

  /** The questions of a lane before it sleeps, in the same order; null when it stays awake. */
  const ask = async (queue: Queue, of: DrainWatch): Promise<SleepNote | null> => {
    const at = now();
    const { idleSince } = of;
    if (idleSince === null || !mayAsk(at, idleSince) || at < of.askAt) return null;
    const fresh = (await readDedicated(role)).get(databaseId);
    if (!fresh || touched(of, at, fresh.touchedAt?.getTime() ?? null)) return null;
    const question = { kind, queues: options.queues, schedules: scope };
    const { decision, openFailures } = await askNextWork(queue, question, at);
    if (!decision.sleep) {
      of.askAt = decision.askAt;
      return null;
    }
    // A worker that has opened the database meanwhile keeps the watch from here on.
    if (await liveWorker(queue, options)) return null;
    const { until, reason } = decision;
    return {
      worker: id,
      since: at,
      until,
      touchedAt: of.touchedAt,
      reason,
      idleSince,
      openFailures,
    };
  };

  return {
    asleep,
    begin() {
      begun = true;
      const at = now();
      if (state.note && says) {
        const reason = allowed ? (wakeReason(at, state.note, touchedAt) ?? 'check') : 'off';
        logWake(kind, databaseId, reason);
      }
      if (!allowed || !says) return;
      const last = state.watch;
      // Passes come every minute: after a long pause nobody knows what happened meanwhile.
      if (last && at - last.seenAt < IDLE_AFTER_MS && last.seenAt - at <= CLOCK_SLACK_MS) {
        watch = { ...last, worker: id, seenAt: at };
        touched(watch, at, touchedAt);
      } else {
        const none = { idleSince: null, touchSeenAt: null, askAt: 0, claimedAt: {} };
        watch = { worker: id, seenAt: at, openedAt: at, touchedAt, ...none };
      }
    },
    quiet: () => watch !== null && options.dispatch,
    stir() {
      stirred = true;
    },
    schedules() {
      if (!watch) return scope;
      const { openedAt, touchSeenAt, claimedAt } = watch;
      const at = now();
      const times = { openedAt, touchedAt: touchSeenAt };
      return {
        ...claimableSchedules(scope, at, times, (name) => claimedAt[name] ?? null),
        onClaimed(names) {
          for (const name of names) claimedAt[name] = at;
        },
      };
    },
    async end(queue, leftMs) {
      // A database that may not sleep has nothing to remember, but a note of before goes.
      if (!begun || !says || (!watch && state.empty)) return;
      try {
        let note: SleepNote | null = null;
        if (watch) {
          watch.idleSince = stirred || !queue ? null : (watch.idleSince ?? watch.seenAt);
          if (queue && leftMs > 0) {
            note = await answersWithin(Math.min(REST_WAIT_MS, leftMs), ask(queue, watch)).catch(
              (error) => {
                failed(error);
                return null;
              },
            );
          }
          if (stirred) watch.idleSince = null;
        }
        await answersWithin(NOTE_WAIT_MS, writeSleepNote(kind, databaseId, note ?? watch, role));
        if (note) logSleep(kind, databaseId, note);
      } catch (error) {
        failed(error);
      }
    },
  };
}

/**
 * One bounded pass of the worker's job over the tenant databases the deployment's region serves (as
 * `admin`: over all; without a database nothing runs). A database that a worker of `kind` says it
 * serves, or that is asleep, is left alone without a connection; one with a live heartbeat of
 * `kind` is skipped; none of them logs anything. The pass starts at another database each minute
 * (`firstDatabase`), so none is starved when the budget ends before the list does, and one that
 * hangs is given up, so that the others have their turn. One that the end of the budget leaves too
 * little time to open is not begun, and not called a failure. Throws `DbEnvError` when the dispatch
 * URL is not set (`assertDispatchConfigured`: never in a regional deployment) and `TypeError` for a
 * database id without one; an error inside one database is logged (`drain.error`) and the next
 * database is tried.
 */
export async function drainOnce(options: DrainOptions): Promise<DrainResult> {
  const { budgetMs, role, tenantRole, kind, dispatch } = options;
  const queues = [...options.queues];
  const build = options.build ?? null;
  const minStartMs = options.minStartMs ?? DRAIN_MIN_START_MS;
  const started = Date.now();
  const left = () => budgetMs - (Date.now() - started);
  assertDispatchConfigured();
  const named =
    options.databaseIds && (await namedDatabases(options.databaseIds, 'drainOnce', role));
  const served = await servedByWorker(options);
  const databases = (named ?? (await databasesToServe(options, Math.max(0, left() / 2)))).filter(
    (database) => !served.has(database.id),
  );
  const minute = Math.floor((options.now?.getTime() ?? Date.now()) / MINUTE_MS);
  const first = firstDatabase(minute, databases.length);
  drainId ??= newId();
  const id = drainId;
  const result: DrainResult = { ran: false, dispatched: 0, jobs: 0, failed: 0, ms: 0 };

  const scheduleOptions: ScheduleOptions = {
    ...(options.tenantIds ? { tenantIds: options.tenantIds } : {}),
    ...(options.scheduleNames ? { scheduleNames: options.scheduleNames } : {}),
  };

  /** Asks whether this process reaches the database; one that it does not is named once. */
  const reached = async (databaseId: string): Promise<boolean> => {
    if (!tenantRole) return true;
    const { role: as, why } = await tenantReach(databaseId);
    if (as !== 'off') return true;
    result.unreached = [...(result.unreached ?? []), databaseId];
    console.warn(`drain.database_off ${JSON.stringify({ kind, databaseId, why })}`);
    return false;
  };

  const pass = async (queue: Queue, rest: DrainRest | null, dedicated: boolean): Promise<void> => {
    const { databaseId } = queue;
    if (await liveWorker(queue, options)) return;
    rest?.begin();
    const passStarted = Date.now();
    let dispatched = 0;
    let jobs = 0;
    let failed = 0;
    // A scratch schema of a test has its queues already, with the test's short limits.
    if (options.schema === undefined) await queue.ensureQueues();
    await queue.beat({ id, kind: 'drain', queues, build, startedAt: drainStartedAt });
    // Expired jobs (a pass or a worker that died) return to the queue only here.
    await queue.supervise();
    // A schedule is for a tenant job: the admin drain claims none. Its jobs are sent before the
    // dispatch pass, so this pass runs them too. A schedule that fails is logged and never keeps
    // the pass from delivering the events.
    if (dispatch && role === 'client') {
      try {
        await syncSchedules(queue, scheduleOptions);
        const claimable = rest?.schedules() ?? scheduleOptions;
        // The events and the jobs of everybody come after it, in the same budget: the questions of
        // `among` have a part of it, where a worker gives them a loop of their own.
        const askMs = left() * ASK_PART;
        const { sent } = await runSchedules(queue, { ...claimable, askMs });
        if (sent > 0) rest?.stir();
      } catch (error) {
        rest?.stir();
        logError({ kind, databaseId, step: 'schedules' }, error);
      }
    }
    if (dispatch) {
      const counts = await dispatchOnce(queue, {
        build,
        ...(options.tenantIds ? { tenantIds: options.tenantIds } : {}),
        ...(options.workerIds ? { workerIds: [...options.workerIds, id] } : {}),
      });
      dispatched = counts.sent;
      if (counts.claimed > 0) rest?.stir();
    }
    // One job at a time: a job is fetched only when it starts, so none waits fetched and unrun.
    let found = true;
    let on = true;
    while (on && found && left() >= minStartMs) {
      found = false;
      for (const name of queues) {
        if (left() < minStartMs) break;
        // A database that is not reached any more keeps its jobs.
        on = await reached(databaseId);
        if (!on) break;
        const [job] = await queue.fetch(name, { batchSize: 1 });
        if (!job) continue;
        found = true;
        rest?.stir();
        const run = () =>
          runJob(job, {
            queue,
            role,
            ...(tenantRole ? { tenantRole } : {}),
            timeLimitMs: Math.max(1, Math.min(RUN_LIMIT_MS, left())),
            overlap: () =>
              buildsOverlap(
                queue,
                options.workerIds ? [...options.workerIds, id] : undefined,
                build,
              ),
          });
        const outcome = await (rest?.quiet() ? withoutTouch(databaseId, run) : run());
        jobs++;
        if (outcome !== 'failed') continue;
        failed++;
        // Only the client side reads queue `dead`, and it may sleep. Not awaited, as in a lane.
        if (kind === 'staff' && dedicated && job.lastAttempt) {
          void touchDatabase(databaseId, { role });
        }
      }
    }
    if (role === 'client' && on && left() > 0) {
      await consumeDead(queue, { role, ...(tenantRole ? { tenantRole } : {}) });
    }
    const ms = Date.now() - passStarted;
    result.ran = true;
    result.dispatched += dispatched;
    result.jobs += jobs;
    result.failed += failed;
    console.log(`drain.run ${JSON.stringify({ kind, databaseId, dispatched, jobs, failed, ms })}`);
  };

  const rules = databases.some((d) => d.kind === 'dedicated') ? await sleepRules(options) : null;
  /** How long the quickest and the slowest opening of this pass took (milliseconds). */
  let quickest: number | null = null;
  let slowest = 0;
  for (const { id: databaseId, kind: databaseKind } of [
    ...databases.slice(first),
    ...databases.slice(0, first),
  ]) {
    if (left() <= 0) break;
    const dedicated = databaseKind === 'dedicated';
    const rest =
      dedicated && rules ? await restOf(databaseId, rules, scheduleOptions, id, options) : null;
    if (rest?.asleep) continue;
    // In less time than the quickest opening of this pass took, none opens: the pass ends here,
    // without a connection. Likewise when the question about its sleep used up what was left.
    const openMs = Math.min(OPEN_WAIT_MS, left() / 2);
    if (openMs <= 0 || (quickest !== null && openMs < Math.min(quickest, OPEN_TRY_MS))) break;
    let queue: Queue | null = null;
    try {
      // Asked before the queue is opened: `off` writes nothing there, not even a connection of it.
      if (!(await answersWithin(openMs, reached(databaseId)))) continue;
      const began = Date.now();
      queue = await openWithin(openMs, {
        databaseId,
        oneTenant: dedicated,
        ...(options.schema === undefined ? {} : { schema: options.schema }),
        ...(options.superviseIntervalSeconds === undefined
          ? {}
          : { superviseIntervalSeconds: options.superviseIntervalSeconds }),
        ...(options.tenantIds ? { tenantIds: options.tenantIds } : {}),
      });
      const took = Date.now() - began;
      quickest = Math.min(quickest ?? took, took);
      slowest = Math.max(slowest, took);
      await answersWithin(left() + PASS_SLACK_MS, pass(queue, rest, dedicated));
      await rest?.end(queue, left());
    } catch (error) {
      // An opening the budget cut off sooner than another one of this pass took says nothing
      // about the database: no line. A later pass begins nearer to it (`firstDatabase`).
      const cutOff = queue === null && error instanceof OpeningTimeout && openMs < slowest;
      if (!cutOff) logError({ kind, databaseId }, error);
      await rest?.end(null, 0);
    } finally {
      // One that hangs is closed when its connections end; nobody waits for that.
      if (queue) await settlesWithin(2 * CLOSE_MS, queue.close({ timeoutMs: CLOSE_MS }));
    }
  }
  result.ms = Date.now() - started;
  return result;
}
