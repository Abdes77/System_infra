// Helpers of the online step tests: tenants with and without legal entities, and their rows read
// as the migrator inside each tenant's own context (`app.tenant_id`), never across tenants.
import type { Actor, DbTarget } from '../../../db/src/contract.ts';
import { newId } from '../../../db/src/id.ts';
import {
  createTestTenant,
  purgeTenant,
  tenantDatabases,
  withConn,
} from '../../../db/src/testing.ts';

export const TEST_ACTOR: Actor = { userId: null, staffId: null, requestId: 'online-step-test' };

/** The database of each tenant `tenants()` made; a tenant made elsewhere is on `main`. */
const targets = new Map<string, DbTarget>();

/**
 * Runs statements as the migrator in one transaction set to the tenant, on the database that
 * holds it; rolled back unless `keep`.
 */
export async function asTenant<T = Record<string, unknown>>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
  keep = false,
): Promise<T[]> {
  return withConn('migrator', targets.get(tenantId) ?? 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query(keep ? 'commit' : 'rollback');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

export interface EntityRow {
  tenant_id: string;
  id: string;
  code: string;
  name: string;
  base_currency: string;
  is_default: boolean;
  version: number;
}

/** The tenant's legal entities, by code. */
export const entitiesOf = (tenantId: string) =>
  asTenant<EntityRow>(
    tenantId,
    `select tenant_id::text, id::text, code, name, base_currency, is_default, version
       from tenant.legal_entities order by code`,
  );

/** The tenant's audit rows of legal entities, oldest first. */
export const entityAuditOf = (tenantId: string) =>
  asTenant<{ tenant_id: string; action: string; object_id: string; request_id: string }>(
    tenantId,
    `select tenant_id::text, action, object_id, request_id from tenant.audit_log
      where object_kind = 'legal_entity' order by at, id`,
  );

/** The tenant's outbox rows of legal entities. */
export const entityOutboxOf = (tenantId: string) =>
  asTenant<{ tenant_id: string; topic: string; payload: { id?: string } }>(
    tenantId,
    `select tenant_id::text, topic, payload from tenant.outbox
      where topic like 'money.entity.%' order by id`,
  );

/** A non-default entity with code `MAIN`, as an older release might have left it. */
export async function insertPlainMain(tenantId: string): Promise<string> {
  const id = newId();
  await asTenant(
    tenantId,
    `insert into tenant.legal_entities (tenant_id, id, code, name, base_currency, is_default)
     values ($1::uuid, $2::uuid, 'MAIN', 'Old main', 'EUR', false)`,
    [tenantId, id],
    true,
  );
  return id;
}

/**
 * Fresh tenants (without any legal entity), purged after the file. They take turns over the tenant
 * databases of the run (`main` alone, or `main` and `b` under split), so two of them are on both.
 */
export function tenants() {
  const made: string[] = [];
  return {
    async create(count: number): Promise<string[]> {
      const databases = tenantDatabases();
      const ids: string[] = [];
      for (let i = 0; i < count; i++) {
        const database = databases[i % databases.length]?.id;
        const { tenantId, target } = await createTestTenant({ database });
        targets.set(tenantId, target);
        made.push(tenantId);
        ids.push(tenantId);
      }
      return ids.sort();
    },
    async purge() {
      for (const id of made.splice(0)) await purgeTenant(id);
    },
  };
}
