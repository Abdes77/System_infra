// Helpers of the write-path tests: reading back outbox rows and pointers outside the code under test.
import type { Change, Row, TestTenant } from '../../src/contract.ts';
import { newTenantId, withConn } from '../../src/testing.ts';

/** Runs `fn` as `role` in a transaction of the tenant that is rolled back afterwards. */
export function inTenantAs<T>(
  role: 'admin' | 'client',
  tenant: TestTenant,
  fn: (
    query: <R extends Row = Row>(text: string, params?: unknown[]) => Promise<R[]>,
  ) => Promise<T>,
): Promise<T> {
  return withConn(role, tenant.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
    try {
      return await fn((text, params = []) => c.query(text, params));
    } finally {
      await c.query('rollback');
    }
  });
}

/** Pointers as the dispatcher sees them: every tenant, no tenant set. */
export function pointers<R extends Row = Row>(
  tenant: TestTenant,
  where: string,
  params: unknown[],
): Promise<R[]> {
  const text = `select tenant_id::text, outbox_id::text, topic,
      to_char(run_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US') as run_at
    from jobs.due where ${where} order by seq`;
  return withConn('dispatch', tenant.target, (c) => c.query<R>(text, params));
}

/** A change that writes nothing itself; `over` replaces any part. */
export function testChange<T = string>(request: string, over: Partial<Change<T>> = {}): Change<T> {
  return {
    actor: { userId: null, staffId: null, requestId: request },
    action: 'test.pointer',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => 'done' as T,
    audit: () => ({ request }),
    events: () => [{ topic: 'test.pointer', payload: { request } }],
    ...over,
  };
}

/** A topic no other test uses, so pointers of a rolled-back change can be counted. */
export const uniqueTopic = (prefix = 'test.pointer') =>
  `${prefix}.${newTenantId().replaceAll('-', '')}`;
