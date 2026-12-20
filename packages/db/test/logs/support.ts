// Helpers of the log-table tests (T11AS03): rows seeded straight into one of the four tables as
// `erp_admin`, and reads of both tables outside the code under test.
import type { Row, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { withConn } from '../../src/testing.ts';

export type OutboxName = 'tenant.outbox' | 'tenant.outbox_v2';
export type AuditName = 'tenant.audit_log' | 'tenant.audit_log_v2';

/** Runs `fn` as `erp_admin` in a committed transaction of the tenant. */
export function asAdmin<T>(
  tenant: TestTenant,
  fn: (
    query: <R extends Row = Row>(text: string, params?: unknown[]) => Promise<R[]>,
  ) => Promise<T>,
): Promise<T> {
  return withConn('admin', tenant.target, async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const result = await fn((text, params = []) => c.query(text, params));
      await c.query('commit');
      return result;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** One due outbox row of the tenant in `table`; its id (or the given one). */
export async function seedOutbox(
  tenant: TestTenant,
  table: OutboxName,
  topic: string,
  options: { id?: string; agoSeconds?: number } = {},
): Promise<string> {
  const id = options.id ?? newId();
  await asAdmin(tenant, (q) =>
    q(
      `insert into ${table} (tenant_id, id, topic, payload, available_at)
       values ($1::uuid, $2::uuid, $3, $4::jsonb, now() - make_interval(secs => $5::int))`,
      [tenant.tenantId, id, topic, JSON.stringify({ topic }), options.agoSeconds ?? 1],
    ),
  );
  return id;
}

/** The outbox row `id` of the tenant in `table`, or undefined. */
export async function outboxIn(
  tenant: TestTenant,
  table: OutboxName,
  id: string,
): Promise<{ attempts: number; processed: boolean; processed_at: Date | null } | undefined> {
  const rows = await asAdmin(tenant, (q) =>
    q<{ attempts: number; processed: boolean; processed_at: Date | null }>(
      `select attempts, processed_at is not null as processed, processed_at from ${table}
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tenant.tenantId, id],
    ),
  );
  return rows[0];
}

/** How many rows of the tenant in each of the four tables match `where` (`$1` is the tenant). */
export async function countsWhere(
  tenant: TestTenant,
  where: { audit: string; outbox: string },
  params: unknown[],
): Promise<Record<AuditName | OutboxName, number>> {
  return asAdmin(tenant, async (q) => {
    const count = async (table: string, condition: string) =>
      (
        await q<{ n: number }>(
          `select count(*)::int as n from ${table} where tenant_id = $1::uuid and ${condition}`,
          [tenant.tenantId, ...params],
        )
      )[0]?.n ?? 0;
    return {
      'tenant.audit_log': await count('tenant.audit_log', where.audit),
      'tenant.audit_log_v2': await count('tenant.audit_log_v2', where.audit),
      'tenant.outbox': await count('tenant.outbox', where.outbox),
      'tenant.outbox_v2': await count('tenant.outbox_v2', where.outbox),
    };
  });
}
