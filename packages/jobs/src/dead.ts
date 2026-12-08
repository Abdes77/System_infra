// The consumer of queue `dead` (docs/design/part-02.md sections 2.5 and 2.11): one row of
// `jobs.failures` per job that failed for good. pg-boss copies the failed job's id, queue, retries
// and stored output into its dead-letter copy; the queue client hands them out as `failed`. The
// output is the `{ code, message }` the runner passed to `fail` (already scrubbed), or nothing
// of ours when pg-boss expired the job itself: then the code is `expired`.
import { currentDbRole, type DbRole, failEvent, getTenantDb } from '@erp/db';
import {
  DEAD_QUEUE,
  type FailureInput,
  parseQueueData,
  type Queue,
  type QueueJob,
  type QueueJobData,
  SETTLE_JOB,
} from '@erp/db/queue';

const BATCH = 20;
const DEFAULT_MAX = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPIRED_MESSAGE = 'The job ran past its time limit without an answer, on every attempt.';
const UNKNOWN_MESSAGE = 'The job failed for good.';
// What `failures.add` takes as a job name (the queue client's pattern); data that was refused
// may hold anything, and a name outside the pattern would make `failures.add` throw.
const JOB_NAME = /^@?[A-Za-z0-9_][A-Za-z0-9_.*-]{0,199}$/;
/** The job of a dead job whose data names none. No job is called so: `@` names are reserved. */
const UNKNOWN_JOB = '@unknown';

export interface ConsumeDeadOptions {
  /** The process's database role, for `failEvent` (default `currentDbRole()`). */
  role?: DbRole;
  /** The most dead jobs one call takes (default 200). */
  max?: number;
}

/** The ids of the data, read leniently: refused data still gives a row. */
function idsOf(data: unknown): {
  job: string;
  tenantId: string | null;
  ref: QueueJobData['ref'];
  ok: boolean;
} {
  try {
    const d = parseQueueData(data);
    return { job: d.job, tenantId: d.tenantId, ref: d.ref, ok: true };
  } catch {
    const o = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
    const uuid = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v.toLowerCase() : null);
    return {
      job: typeof o.job === 'string' && JOB_NAME.test(o.job) ? o.job : UNKNOWN_JOB,
      tenantId: uuid(o.tenantId),
      ref: uuid(o.ref),
      ok: false,
    };
  }
}

function failureRow(dead: QueueJob): { row: FailureInput; expired: boolean; ok: boolean } {
  const ids = idsOf(dead.data);
  const failed = dead.failed;
  const expired = failed !== undefined && failed.failure === null;
  const failure = expired
    ? { code: 'expired', message: EXPIRED_MESSAGE }
    : (failed?.failure ?? { code: 'error', message: UNKNOWN_MESSAGE });
  return {
    row: {
      id: failed?.id ?? dead.id,
      queue: failed?.queue ?? dead.queue,
      job: ids.job,
      tenantId: ids.tenantId,
      outboxId: ids.ref,
      attempts: failed?.attempts ?? 1,
      code: failure.code,
      message: failure.message,
    },
    expired,
    ok: ids.ok,
  };
}

/**
 * Takes the jobs of `dead` and writes one `jobs.failures` row per failed job (a repeated dead
 * job adds nothing). For a job that expired without a runner it also marks the event failed for
 * good (`failEvent`) inside the job's tenant. Resolves to the number of dead jobs taken.
 */
export async function consumeDead(queue: Queue, options: ConsumeDeadOptions = {}): Promise<number> {
  const role = options.role ?? currentDbRole();
  const max = options.max ?? DEFAULT_MAX;
  let taken = 0;
  while (taken < max) {
    const jobs = await queue.fetch(DEAD_QUEUE, { batchSize: Math.min(BATCH, max - taken) });
    if (jobs.length === 0) break;
    for (const dead of jobs) {
      const { row, expired, ok } = failureRow(dead);
      await queue.failures.add(row);
      if (expired && ok && row.outboxId && row.tenantId && row.job !== SETTLE_JOB) {
        // The runner did this for a throw on the last attempt; an expiry had no runner. A tenant
        // gone meanwhile has no event left to mark.
        const { tenantId, outboxId } = row;
        await Promise.resolve()
          .then(() => failEvent(getTenantDb(tenantId, role), outboxId))
          .catch(() => {});
      }
      await queue.complete(DEAD_QUEUE, dead.id);
      taken++;
    }
  }
  return taken;
}
