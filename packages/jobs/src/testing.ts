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
  type Queue,
  WORK_QUEUES,
} from '@erp/db/queue';
import { type ScratchQueue, scratchQueue } from '@erp/db/testing';
import { consumeDead } from './dead.ts';
import { dispatchOnce } from './dispatch.ts';
import { forgetLastLists } from './drain.ts';
import { clearRegistry } from './registry.ts';
import { clearReportThrottle } from './report.ts';
import { type RunOutcome, runJob } from './run.ts';

/** Empties the throttle of background reports (one per key every 10 minutes). */
export function resetReportThrottle(): void {
  clearReportThrottle();
}

/** The drain pass knows no list of databases any more, as in a process that has just started. */
export function resetDrainLists(): void {
  forgetLastLists();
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
}

const BATCH = 50;
/**
 * How often one pass fetches a queue again. A fetch gives a tenant's jobs one or a few at a time, so
 * with one fetch a pass `maxPasses` would count the jobs of one tenant instead of the rounds of work.
 * A job that queues itself for ever still ends the run, after `maxPasses` times as many. A test that
 * needs a job left waiting at the end of a pass gives its tenant more jobs than one pass takes
 * (delivery.test.ts, "settles the events").
 */
const FETCHES_PER_PASS = 20;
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

/** One pass of every work queue: fetches what of `tenantIds` is ready, again and again, and runs it. */
async function runReady(
  queue: Queue,
  tenantIds: readonly string[],
  timeLimitMs: number | undefined,
  ran: RanJob[],
) {
  let fetched = 0;
  for (const name of WORK_QUEUES) {
    for (let round = 0; round < FETCHES_PER_PASS; round++) {
      const jobs = await queue.fetch(name, { batchSize: BATCH, tenantIds });
      if (jobs.length === 0) break;
      for (const job of jobs) {
        fetched++;
        const outcome = await runJob(job, {
          queue,
          ...(timeLimitMs === undefined ? {} : { timeLimitMs }),
        });
        ran.push(ranOf(job.data, outcome));
      }
    }
  }
  return fetched;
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
