// A job's own "failed for good" (review G, findings G1 to G3,
// autobuild/reviews/chain-f/G-concurrency.md): a handler that closes what it began on its last
// attempt (a workflow run `failed`, a computed field `failed`, a schedule armed anew) never gets
// to do so when the run fails for good outside it: before the handler starts (the tenant's
// runtime cannot be read), when the run is cut off at its time limit, or when the job expired
// without a runner. `defineJob` therefore takes `failed(ctx)`: the runner calls it after the last
// attempt failed (`runJob`, beside `failEvent`), and the consumer of `dead` calls it for a job
// that expired without a runner.
//
// The hook runs inside the job's tenant with a time limit of its own; what it throws is logged
// and changes nothing of the job's end. It may run twice for one event (a failed last attempt
// and its dead job) or never (the tenant's database is away too), so it must be safe to repeat
// and each such job also has a daily pass that closes what is left.
import { type DbRole, getTenantDb, outboxRow, withTickReach } from '@erp/db';
import { type FailedContext, jobByName } from './registry.ts';

/** The time a `failed` hook gets (milliseconds). */
export const FAILED_HOOK_MS = 5_000;

export interface FailedJob {
  /** The queue job's id: the request id of the hook's actor is `job:<id>`. */
  id: string;
  job: string;
  tenantId: string;
  /** The outbox id; null for a scheduled job. */
  ref: string | null;
  /** The code the job failed with (`timeout`, `expired`, a handler's own, `error`). */
  code: string;
}

/**
 * Calls the `failed` hook of the job, if it has one. Never throws. The hook's tenant is opened as
 * `role`, or with `tenantRole` `reach` (a job of the staff side) by the reach of its database.
 */
export async function runFailedHook(
  failed: FailedJob,
  role: DbRole,
  tenantRole?: 'reach',
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const def = jobByName(failed.job);
    const hook = def?.failed;
    if (!def || !hook) return;
    const controller = new AbortController();
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new Error('the failed hook ran past its time limit'));
      }, FAILED_HOOK_MS);
    });
    const byReach = tenantRole === 'reach';
    const run = async () => {
      const db = byReach ? getTenantDb(failed.tenantId) : getTenantDb(failed.tenantId, role);
      let event: FailedContext['event'];
      const { ref } = failed;
      if (ref) {
        const row = await db.read((tx) => outboxRow(tx, ref));
        // The event is gone (its tenant's rows were swept or the id is not this tenant's).
        if (!row) return;
        event = { id: row.id, topic: row.topic, payload: row.payload, createdAt: row.createdAt };
      }
      await hook({
        job: def.name,
        tenantId: failed.tenantId,
        db,
        actor: { userId: null, staffId: null, requestId: `job:${failed.id}` },
        ...(event ? { event } : {}),
        code: failed.code,
        signal: controller.signal,
      });
    };
    const running = byReach ? withTickReach(run) : run();
    running.catch(() => {});
    await Promise.race([running, limit]);
  } catch {
    // Only the names: what a hook throws may hold tenant data.
    console.error(
      `job.failed_hook ${JSON.stringify({ job: failed.job, tenantId: failed.tenantId, code: failed.code })}`,
    );
  } finally {
    clearTimeout(timer);
  }
}
