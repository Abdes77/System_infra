// Test support of the knowledge base (track TKNW): a tenant with `knowledge.core` and
// `knowledge.crawl` granted and an administrator acting in it, and readers of the audit rows and
// events the store writes. Rows the store never writes (website facts) are seeded by each test
// with plain SQL through `inChange`.
import type { Actor, TenantDb } from '@erp/db';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant } from '../../src/testing.ts';
import { grantFeatures, inChange, unique } from '../inbox/support.ts';

export { inChange, unique };

export const KNOWLEDGE_FEATURES = ['knowledge.core', 'knowledge.crawl'] as const;

export interface KnowledgeTenant {
  tenantId: string;
  db: TenantDb;
  /** The owner, an administrator of the tenant. */
  userId: string;
  /** A new actor for the owner (its own request id). */
  actor: () => Actor;
}

/** A new tenant with the knowledge keys granted (they start off). */
export async function knowledgeTenant(prefix = 'kn'): Promise<KnowledgeTenant> {
  const email = `${unique('o')}@knowledge.test`;
  const tenant = await seedTenant({ subdomain: unique(prefix), plan: 'standard', users: [email] });
  await grantFeatures(tenant.tenantId, KNOWLEDGE_FEATURES);
  const userId = tenant.users[email] as string;
  return {
    tenantId: tenant.tenantId,
    db: getTenantDb(tenant.tenantId),
    userId,
    actor: () => ({ userId, staffId: null, requestId: `knowledge-test-${newId()}` }),
  };
}

/** Rows of a query in the tenant (`$1` is the tenant id). */
export function rows<R extends Record<string, unknown>>(
  t: KnowledgeTenant,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return t.db.read((tx) => tx.query<R>(sql, [tx.tenantId, ...params]));
}

/** Rows of the tenant as the migrator reads them (audit and outbox are not the app's to read). */
export function asMigrator<R>(
  t: KnowledgeTenant,
  sql: string,
  params: unknown[] = [],
): Promise<R[]> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const out = (await c.query(sql, [t.tenantId, ...params])) as R[];
    await c.query('commit');
    return out;
  });
}

/** The audit rows of one fact, oldest first. */
export function auditOf(t: KnowledgeTenant, id: string) {
  return asMigrator<{ action: string; actor_user_id: string | null; detail: unknown }>(
    t,
    `select action, actor_user_id::text, detail from tenant.audit_log
      where tenant_id = $1::uuid and object_kind = 'knowledge_item' and object_id = $2
      order by at, id`,
    [id],
  );
}

/** The `knowledge.item.changed` events that name one fact. */
export function eventsOf(t: KnowledgeTenant, id: string) {
  return asMigrator<{ payload: unknown }>(
    t,
    `select payload from tenant.outbox
      where tenant_id = $1::uuid and topic = 'knowledge.item.changed' and payload->>'id' = $2`,
    [id],
  );
}
