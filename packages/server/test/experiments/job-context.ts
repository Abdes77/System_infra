// The context the runner gives one run of the hourly job of a tenant's tests, for a step or the job.
import { commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { EXPERIMENTS_TENANT_TICK_JOB } from '@erp/server/experiments';

/** The context, and the statements its reads made. */
export function jobContext(
  tenantId: string,
  over: Partial<JobContext> = {},
): { ctx: JobContext; statements: string[] } {
  const db = getTenantDb(tenantId);
  const statements: string[] = [];
  // A handle of its own, which `commitChange` takes as it takes the one of the runner.
  const counted: TenantDb = Object.assign(getTenantDb(tenantId), {
    read: <T>(fn: Parameters<typeof db.read<T>>[0]) =>
      db.read<T>((tx) =>
        fn({
          ...tx,
          query: (text, params) => {
            statements.push(text);
            return tx.query(text, params);
          },
        }),
      ),
  });
  const ctx: JobContext = {
    job: EXPERIMENTS_TENANT_TICK_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: counted,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${EXPERIMENTS_TENANT_TICK_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
    ...over,
  };
  return { ctx, statements };
}
