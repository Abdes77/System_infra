// The stand-in for the missing worker host, "drain mode" (docs/design/part-02.md sections 2.7 and
// 4, "Processes"): the every-minute cron route runs one bounded pass of the worker's job when no
// worker has shown a heartbeat for 30 seconds. Per tenant database the pass opens a queue, beats
// as kind `drain`, runs one supervise pass (pg-boss returns expired jobs only there), dispatches
// once (when asked), then fetches and runs one job at a time with `runJob` while at least
// `minStartMs` (3 seconds) of the budget are left (a client pass with dispatch syncs and claims
// its schedules first), takes the final failures of `dead` (client only) and closes the
// queue. It never uses pg-boss's `work` loop: `fetch` and the queue's exclusive keys decide which
// pass runs a job, so two overlapping passes never run one job twice.
import type { DbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  assertDispatchConfigured,
  localDispatchIds,
  openQueue,
  type Queue,
  type WorkerKind,
  type WorkQueueName,
} from '@erp/db/queue';
import { consumeDead } from './dead.ts';
import { buildsOverlap, dispatchOnce } from './dispatch.ts';
import { scrubMessage } from './registry.ts';
import { RUN_LIMIT_MS, runJob } from './run.ts';
import { runSchedules, syncSchedules } from './schedules.ts';

/** A heartbeat of a `worker` (or `staff`) younger than this keeps the drain away (seconds). */
export const DRAIN_LIVE_SECONDS = 30;
/** A job starts only while at least this much of the budget is left (milliseconds). */
export const DRAIN_MIN_START_MS = 3_000;
const CLOSE_MS = 1_000;
const MAX_LOG_MESSAGE = 300;

export interface DrainOptions {
  /** The time the pass may use, in milliseconds; a running job is cut off when it ends. */
  budgetMs: number;
  /**
   * A job starts only while at least this much of the budget is left, in milliseconds (default
   * `DRAIN_MIN_START_MS`): a queue whose jobs need longer names it, so none is cut off.
   */
  minStartMs?: number;
  /** The database role the jobs run in. */
  role: Extract<DbRole, 'client' | 'admin'>;
  /** The kind of worker whose heartbeat keeps the drain away. */
  kind: Extract<WorkerKind, 'worker' | 'staff'>;
  /** The queues whose jobs this pass runs. */
  queues: readonly WorkQueueName[];
  /** Runs one dispatch pass first (the client only). */
  dispatch: boolean;
  /** The build this process runs, written into the drain heartbeat. */
  build?: string | null;
  /** Test seam: the time the heartbeat window ends at (default: the database's now). */
  now?: Date;
  /** Test seam: look only at these heartbeat rows ([] looks at none). */
  workerIds?: readonly string[];
  /** Test seam: a scratch pg-boss schema; its queues were created by the test. */
  schema?: string;
  /**
   * Test seam: the tenant databases to drain (default: `localDispatchIds`, those with a dispatch
   * URL the deployment's region serves; for the role `admin` of every region). A scratch `schema`
   * exists in one database only, so a test that passes `schema` names that database.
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

/**
 * One bounded pass of the worker's job over the tenant databases the deployment's region serves (as
 * `admin`: over all). A database with a live heartbeat of `kind` is skipped and logs nothing;
 * without a database nothing runs. Throws `DbEnvError` when the dispatch URL is not set
 * (`assertDispatchConfigured`: never in a regional deployment) and `TypeError` for a database id
 * without one; an error inside one database is logged (`drain.error`) and the next database is
 * tried.
 */
export async function drainOnce(options: DrainOptions): Promise<DrainResult> {
  const { budgetMs, role, kind, dispatch } = options;
  const queues = [...options.queues];
  const build = options.build ?? null;
  const minStartMs = options.minStartMs ?? DRAIN_MIN_START_MS;
  const started = Date.now();
  const left = () => budgetMs - (Date.now() - started);
  assertDispatchConfigured();
  // Given databases stay as given, whatever their region; each needs a dispatch URL.
  const reachable = await localDispatchIds(undefined, options.databaseIds ? 'admin' : role);
  const databaseIds = options.databaseIds ? [...options.databaseIds] : reachable;
  for (const databaseId of databaseIds) {
    if (!reachable.includes(databaseId)) {
      throw new TypeError(`drainOnce: no dispatch URL for tenant database "${databaseId}"`);
    }
  }
  drainId ??= newId();
  const id = drainId;
  const result: DrainResult = { ran: false, dispatched: 0, jobs: 0, failed: 0, ms: 0 };

  const pass = async (queue: Queue): Promise<void> => {
    const live = await queue.liveWorker(kind, DRAIN_LIVE_SECONDS, {
      ...(options.now ? { now: options.now } : {}),
      ...(options.workerIds ? { ids: options.workerIds } : {}),
    });
    if (live) return;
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
      const scheduleOptions = {
        ...(options.tenantIds ? { tenantIds: options.tenantIds } : {}),
        ...(options.scheduleNames ? { scheduleNames: options.scheduleNames } : {}),
      };
      try {
        await syncSchedules(queue, scheduleOptions);
        await runSchedules(queue, scheduleOptions);
      } catch (error) {
        logError({ kind, databaseId: queue.databaseId, step: 'schedules' }, error);
      }
    }
    if (dispatch) {
      const counts = await dispatchOnce(queue, {
        ...(options.tenantIds ? { tenantIds: options.tenantIds } : {}),
        ...(options.workerIds ? { workerIds: [...options.workerIds, id] } : {}),
      });
      dispatched = counts.sent;
    }
    // One job at a time: a job is fetched only when it starts, so none waits fetched and unrun.
    let found = true;
    while (found && left() >= minStartMs) {
      found = false;
      for (const name of queues) {
        if (left() < minStartMs) break;
        const [job] = await queue.fetch(name, { batchSize: 1 });
        if (!job) continue;
        found = true;
        const outcome = await runJob(job, {
          queue,
          role,
          timeLimitMs: Math.max(1, Math.min(RUN_LIMIT_MS, left())),
          overlap: () =>
            buildsOverlap(queue, options.workerIds ? [...options.workerIds, id] : undefined, build),
        });
        jobs++;
        if (outcome === 'failed') failed++;
      }
    }
    if (role === 'client' && left() > 0) await consumeDead(queue, { role });
    const ms = Date.now() - passStarted;
    result.ran = true;
    result.dispatched += dispatched;
    result.jobs += jobs;
    result.failed += failed;
    console.log(
      `drain.run ${JSON.stringify({ kind, databaseId: queue.databaseId, dispatched, jobs, failed, ms })}`,
    );
  };

  for (const databaseId of databaseIds) {
    if (left() <= 0) break;
    let queue: Queue | null = null;
    try {
      queue = await openQueue({
        databaseId,
        ...(options.schema === undefined ? {} : { schema: options.schema }),
        ...(options.superviseIntervalSeconds === undefined
          ? {}
          : { superviseIntervalSeconds: options.superviseIntervalSeconds }),
        ...(options.tenantIds ? { tenantIds: options.tenantIds } : {}),
      });
      await pass(queue);
    } catch (error) {
      logError({ kind, databaseId }, error);
    } finally {
      await queue?.close({ timeoutMs: CLOSE_MS }).catch(() => {});
    }
  }
  result.ms = Date.now() - started;
  return result;
}
