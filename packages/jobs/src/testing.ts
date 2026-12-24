// @erp/jobs/testing: helpers for tests. There is no in-memory queue: `runJobsUntilIdle` runs the
// real dispatcher and runner on real scratch queues with zero retry delays, so a test takes the
// same code path as the worker, failures included. It claims and deletes the real pointers of
// the tenants it is given and writes final failures into the real `jobs.failures`. Like a worker
// it has one queue per tenant database (under `pnpm test:split`, `main` and `b`): the pointers of
// a database become jobs of that database's queue only. The scratch queues are shared by the test
// files of a process, so every fetch (work queues and `dead`) claims only the jobs of the tenants
// it is given (TS10AS16): a run never runs or returns another test's job.
import {
  assertDispatchConfigured,
  dispatchDatabaseIds,
  parseQueueData,
  QUEUE_SETTINGS,
  type Queue,
  type QueueJob,
  WORK_QUEUES,
  type WorkQueueName,
} from '@erp/db/queue';
import { type ScratchQueue, scratchQueue } from '@erp/db/testing';
import { consumeDead } from './dead.ts';
import { dispatchOnce } from './dispatch.ts';
import { clearRegistry } from './registry.ts';
import { clearReportThrottle } from './report.ts';
import { type RunOutcome, runJob } from './run.ts';

/** Empties the throttle of background reports (one per key every 10 minutes). */
export function resetReportThrottle(): void {
  clearReportThrottle();
}

/** Empties the registries of jobs, subscriptions and schedules. */
export function resetJobs(): void {
  clearRegistry();
}

/** One run of the harness: which job, for which tenant and event, and what became of it. */
export interface RanJob {
  job: string;
  tenantId: string;
  /** The outbox id; null for `@settle` and scheduled jobs. */
  ref: string | null;
  outcome: RunOutcome;
}

export interface RunJobsUntilIdleOptions {
  /** The tenants the test created; pointers of no other tenant are touched. Required. */
  tenantIds: readonly string[];
  /** The time limit of one handler in milliseconds (default: the runner's 20000). */
  timeLimitMs?: number;
  /** The most passes before it gives up with an error (default 200). */
  maxPasses?: number;
  /**
   * Runs the jobs as one worker does (default false: one job after the other): the queues side by
   * side, each with at most `perWorker` jobs and `perTenant` of one tenant at once, and a dispatch
   * beside them whenever `interactive` has nothing left, whatever the other queues still hold.
   * What ran is returned in the order of the fetches and of the jobs within one, whichever ended
   * first. `maxPasses` counts the fetches and dispatches that brought something.
   */
  concurrent?: boolean;
}

const BATCH = 50;
/** The queue `dispatchOnce` sends `@settle` jobs to. */
const SETTLE_QUEUE: WorkQueueName = 'interactive';
const DEFAULT_MAX_PASSES = 200;

// tenant database id -> its scratch queue, opened on first use
const harness = new Map<string, Promise<ScratchQueue>>();

/** The scratch queues of this process, one per tenant database with a dispatch URL. */
function harnessQueues(): Promise<Queue[]> {
  // Without a dispatch URL there is no queue at all: say so rather than find nothing to do.
  assertDispatchConfigured();
  return Promise.all(
    dispatchDatabaseIds().map(async (databaseId) => {
      let open = harness.get(databaseId);
      if (!open) {
        open = scratchQueue({ databaseId, retryDelay: 0 });
        harness.set(databaseId, open);
        // A failed open is tried again by the next call.
        open.catch(() => {
          if (harness.get(databaseId) === open) harness.delete(databaseId);
        });
      }
      return (await open).queue;
    }),
  );
}

function ranOf(data: unknown, outcome: RunOutcome): RanJob {
  try {
    const d = parseQueueData(data);
    return { job: d.job, tenantId: d.tenantId, ref: d.ref, outcome };
  } catch {
    const o = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
    return {
      job: String(o.job),
      tenantId: String(o.tenantId),
      ref: typeof o.ref === 'string' ? o.ref : null,
      outcome,
    };
  }
}

/** One pass of every work queue: fetches what of `tenantIds` is ready and runs it. */
async function runReady(
  queue: Queue,
  tenantIds: readonly string[],
  timeLimitMs: number | undefined,
  ran: RanJob[],
) {
  let fetched = 0;
  for (const name of WORK_QUEUES) {
    const jobs = await queue.fetch(name, { batchSize: BATCH, tenantIds });
    for (const job of jobs) {
      fetched++;
      const outcome = await runJob(job, {
        queue,
        ...(timeLimitMs === undefined ? {} : { timeLimitMs }),
      });
      ran.push(ranOf(job.data, outcome));
    }
  }
  return fetched;
}

/** One work queue of `drainAsWorker`: the places one worker has for its jobs. */
interface Lane {
  name: WorkQueueName;
  /** The jobs that run now. */
  running: Set<QueueJob>;
  fetching: boolean;
  /** A fetch may bring a job: none yet, the last came back full, a job was sent or has ended. */
  ready: boolean;
}

/** True while `tenantId` has as many jobs of the lane running as `perTenant` allows. */
function tenantIsFull(lane: Lane, tenantId: string): boolean {
  const { perTenant } = QUEUE_SETTINGS[lane.name];
  if (perTenant === null) return false;
  let running = 0;
  for (const job of lane.running) {
    if ((job.data as { tenantId?: unknown } | null)?.tenantId === tenantId) running++;
  }
  return running >= perTenant;
}

/**
 * Drains one queue as one worker does, for `concurrent`: every work queue at once, each with the
 * places of `QUEUE_SETTINGS` (`perWorker`; the fetch keeps `perTenant`), a place filled again as
 * soon as its job has ended, and the dispatch beside them. `batches` gets what ran, one entry per
 * fetch, in the order of the fetches. An error of the harness's own calls starts nothing more and
 * is thrown once everything under way has ended. Resolves to whether there was anything to do.
 */
async function drainAsWorker(
  queue: Queue,
  options: {
    tenantIds: readonly string[];
    timeLimitMs: number | undefined;
    maxPasses: number;
    /** What the whole `runJobsUntilIdle` counted, over all its drains. */
    count: { passes: number };
  },
  batches: RanJob[][],
): Promise<boolean> {
  const { tenantIds, timeLimitMs, maxPasses, count } = options;
  const lanes = WORK_QUEUES.map(
    (name): Lane => ({ name, running: new Set(), fetching: false, ready: true }),
  );
  const settleLane = lanes.find((l) => l.name === SETTLE_QUEUE) as Lane;
  const underWay = new Set<Promise<void>>();
  let failure: { error: unknown } | null = null;
  let worked = false;
  // Something may have written a pointer since the last dispatch began.
  let due = true;
  let dispatching = false;

  const start = (step: () => Promise<void>): void => {
    const run: Promise<void> = step()
      .catch((error: unknown) => {
        failure ??= { error };
      })
      .finally(() => underWay.delete(run));
    underWay.add(run);
  };
  const didWork = (): void => {
    worked = true;
    if (++count.passes > maxPasses) {
      throw new Error(`runJobsUntilIdle: still busy after ${maxPasses} passes`);
    }
  };
  const run = async (lane: Lane, job: QueueJob, batch: RanJob[], at: number): Promise<void> => {
    try {
      const outcome = await runJob(job, {
        queue,
        ...(timeLimitMs === undefined ? {} : { timeLimitMs }),
      });
      batch[at] = ranOf(job.data, outcome);
    } finally {
      lane.running.delete(job);
      lane.ready = true;
      due = true;
    }
  };
  const take = async (lane: Lane): Promise<void> => {
    try {
      const batchSize = Math.min(BATCH, QUEUE_SETTINGS[lane.name].perWorker - lane.running.size);
      const batch: RanJob[] = [];
      batches.push(batch);
      const jobs = await queue.fetch(lane.name, { batchSize, tenantIds });
      if (jobs.length === 0) return;
      // Fewer than asked for: the rest waits for a place of its tenant, that is for a job to end.
      if (jobs.length === batchSize) lane.ready = true;
      jobs.forEach((job, at) => {
        lane.running.add(job);
        start(() => run(lane, job, batch, at));
      });
      didWork();
    } finally {
      lane.fetching = false;
    }
  };
  // The dispatcher's queue: a job is fetched once it is sent, not once the whole dispatch is over.
  const watched: Queue = {
    ...queue,
    async send(name, data, sendOptions) {
      const id = await queue.send(name, data, sendOptions);
      const lane = lanes.find((l) => l.name === name);
      // With every place of its tenant taken the job waits for one of them, not for a fetch.
      if (lane && !tenantIsFull(lane, data.tenantId)) {
        lane.ready = true;
        fill();
      }
      return id;
    },
  };
  const dispatch = async (): Promise<void> => {
    try {
      if ((await dispatchOnce(watched, { tenantIds, workerIds: [] })).claimed > 0) didWork();
    } finally {
      dispatching = false;
    }
  };
  function fill(): void {
    if (failure) return;
    for (const lane of lanes) {
      if (
        !lane.ready ||
        lane.fetching ||
        lane.running.size >= QUEUE_SETTINGS[lane.name].perWorker
      ) {
        continue;
      }
      lane.ready = false;
      lane.fetching = true;
      start(() => take(lane));
    }
    // Never while an `@settle` job may wait (see `runJobsUntilIdle`). It waits in one queue only,
    // and a worker's dispatcher is a loop of its own: the other queues' jobs delay no event.
    const settles = settleLane.ready || settleLane.fetching || settleLane.running.size > 0;
    if (due && !dispatching && !settles) {
      due = false;
      dispatching = true;
      start(dispatch);
    }
  }

  for (;;) {
    fill();
    if (underWay.size > 0) {
      await Promise.race(underWay);
      continue;
    }
    if (failure) throw (failure as { error: unknown }).error;
    if ((await consumeDead(queue, { tenantIds })) === 0) return worked;
    didWork();
    due = true;
  }
}

/**
 * Dispatches the due pointers of `tenantIds`, runs their queue jobs until none is ready and takes
 * their final failures, in every tenant database, again and again until no pointer of those
 * tenants is due and no job of theirs in the scratch queues is ready; resolves to what ran, in
 * order. A job of any other tenant is neither run nor returned. A job queued with a delay (`runAt`,
 * `again` with `afterSeconds`) is not waited for. Pass only tenants the test created.
 */
export async function runJobsUntilIdle(options: RunJobsUntilIdleOptions): Promise<RanJob[]> {
  const tenantIds = options?.tenantIds;
  if (!Array.isArray(tenantIds) || tenantIds.length === 0) {
    throw new TypeError('runJobsUntilIdle: pass the tenants the test created ({ tenantIds })');
  }
  const maxPasses = options.maxPasses ?? DEFAULT_MAX_PASSES;
  const queues = await harnessQueues();
  if (options.concurrent) {
    const batches: RanJob[][] = [];
    const count = { passes: 0 };
    const drain = { tenantIds, timeLimitMs: options.timeLimitMs, maxPasses, count };
    let worked = true;
    while (worked) {
      worked = false;
      for (const queue of queues) worked = (await drainAsWorker(queue, drain, batches)) || worked;
    }
    return batches.flat();
  }
  const ran: RanJob[] = [];
  // The dispatcher runs only once nothing in the scratch queues is ready. A fetch takes a few
  // jobs per tenant, so an `@settle` job can wait behind the tenant's other jobs; a dispatch pass
  // in between would find it waiting and leave the events those jobs wrote for 60 seconds.
  let drained = true;
  for (let pass = 0; pass < maxPasses; pass++) {
    let claimed = 0;
    let fetched = 0;
    let dead = 0;
    for (const queue of queues) {
      if (drained) claimed += (await dispatchOnce(queue, { tenantIds, workerIds: [] })).claimed;
    }
    for (const queue of queues) {
      fetched += await runReady(queue, tenantIds, options.timeLimitMs, ran);
    }
    for (const queue of queues) dead += await consumeDead(queue, { tenantIds });
    if (drained && claimed === 0 && fetched === 0 && dead === 0) return ran;
    drained = fetched === 0 && dead === 0;
  }
  throw new Error(`runJobsUntilIdle: still busy after ${maxPasses} passes`);
}

/** Closes the harness's scratch queues and drops their schemas; the next run opens new ones. */
export async function closeJobsHarness(): Promise<void> {
  const open = [...harness.values()];
  harness.clear();
  for (const pending of open) {
    const scratch = await pending.catch(() => null);
    await scratch?.drop();
  }
}
