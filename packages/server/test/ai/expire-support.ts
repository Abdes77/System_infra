// What the tests of `ai.conversations.expire` share: the context of one run of the job as the
// runner gives it, rows written through the tenant's own connection and read back as the table
// owner (the client role may not read the audit log).
import { commitChange, getTenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { AI_CONVERSATIONS_EXPIRE_JOB } from '../../src/jobs/ai-conversations-expire.ts';
import { rowsOf } from '../notifications/support.ts';

export function runContext(tenantId: string): JobContext {
  const db = getTenantDb(tenantId);
  return {
    job: AI_CONVERSATIONS_EXPIRE_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${AI_CONVERSATIONS_EXPIRE_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
}

/** Runs `apply` in one write transaction of the tenant. */
export async function write(
  tenantId: string,
  apply: (tx: TenantWriteTx) => Promise<unknown>,
): Promise<void> {
  await commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'test.seed',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await apply(tx);
      return null;
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.seeded', payload: {} }],
  });
}

/** Rows of the tenant's tables, `$1` its id. */
export const rows = <T>(tenantId: string, sql: string, params: unknown[] = []): Promise<T[]> =>
  rowsOf<T>(tenantId, sql, [tenantId, ...params]);
