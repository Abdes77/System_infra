// @erp/jobs/testing: helpers for tests. There is no in-memory queue: `runJobsUntilIdle` runs the
// real dispatcher and runner on a real scratch queue with zero retry delays, so a test takes the
// same code path as the worker, failures included. It claims and deletes the real pointers of
// the tenants it is given and writes final failures into the real `jobs.failures`.
import { parseQueueData, type Queue, WORK_QUEUES } from '@erp/db/queue';
import { type ScratchQueue, scratchQueue } from '@erp/db/testing';
import { consumeDead } from './dead.ts';
import { dispatchOnce } from './dispatch.ts';
import { clearRegistry } from './registry.ts';
import { type RunOutcome, runJob } from './run.ts';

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
const DEFAULT_MAX_PASSES = 200;

let harness: Promise<ScratchQueue> | null = null;

/** The scratch queue of this process, opened on first use. */
function harnessQueue(): Promise<ScratchQueue> {
  if (!harness) {
    harness = scratchQueue({ retryDelay: 0 });
    // A failed open is tried again by the next call.
    harness.catch(() => {
      harness = null;
    });
  }
  return harness;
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

/** One pass of every work queue: fetches what is ready and runs it. */
async function runReady(queue: Queue, timeLimitMs: number | undefined, ran: RanJob[]) {
  let fetched = 0;
  for (const name of WORK_QUEUES) {
    const jobs = await queue.fetch(name, { batchSize: BATCH });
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

/**
 * Dispatches the due pointers of `tenantIds`, runs the queue jobs until none is ready and takes
 * the final failures, again and again until no pointer of those tenants is due and nothing in
 * the scratch queue is ready; resolves to what ran, in order. A job queued with a delay (`runAt`,
 * `again` with `afterSeconds`) is not waited for. Pass only tenants the test created.
 */
export async function runJobsUntilIdle(options: RunJobsUntilIdleOptions): Promise<RanJob[]> {
  const tenantIds = options?.tenantIds;
  if (!Array.isArray(tenantIds) || tenantIds.length === 0) {
    throw new TypeError('runJobsUntilIdle: pass the tenants the test created ({ tenantIds })');
  }
  const maxPasses = options.maxPasses ?? DEFAULT_MAX_PASSES;
  const { queue } = await harnessQueue();
  const ran: RanJob[] = [];
  // The dispatcher runs only once nothing in the scratch queue is ready. A fetch takes a few jobs
  // per tenant, so an `@settle` job can wait behind the tenant's other jobs; a dispatch pass in
  // between would find it waiting and leave the events those jobs wrote for 60 seconds.
  let drained = true;
  for (let pass = 0; pass < maxPasses; pass++) {
    const claimed = drained ? (await dispatchOnce(queue, { tenantIds, workerIds: [] })).claimed : 0;
    const fetched = await runReady(queue, options.timeLimitMs, ran);
    const dead = await consumeDead(queue);
    if (drained && claimed === 0 && fetched === 0 && dead === 0) return ran;
    drained = fetched === 0 && dead === 0;
  }
  throw new Error(`runJobsUntilIdle: still busy after ${maxPasses} passes`);
}

/** Closes the harness's scratch queue and drops its schema; the next run opens a new one. */
export async function closeJobsHarness(): Promise<void> {
  const open = harness;
  harness = null;
  if (!open) return;
  const scratch = await open.catch(() => null);
  await scratch?.drop();
}
