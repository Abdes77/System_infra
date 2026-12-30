// One run of the hourly job of a tenant's tests, as the runner starts it.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { EXPERIMENTS_TENANT_TICK_JOB } from '@erp/server/experiments';

/** The context of one run as the runner gives it, and the statements its reads made. */
export function tickContext(
  tenantId: string,
  over: Partial<JobContext> = {},
): { ctx: JobContext; statements: string[] } {
  const db = getTenantDb(tenantId);
  const statements: string[] = [];
  const ctx: JobContext = {
    job: EXPERIMENTS_TENANT_TICK_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    remainingMs: () => 20_000,
    signal: new AbortController().signal,
    db: {
      tenantId,
      read: (fn) =>
        db.read((tx) =>
          fn({
            ...tx,
            query: (text, params) => {
              statements.push(text);
              return tx.query(text, params);
            },
          }),
        ),
    },
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${EXPERIMENTS_TENANT_TICK_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
    ...over,
  };
  return { ctx, statements };
}
