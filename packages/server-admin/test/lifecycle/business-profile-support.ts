// A tenant with a row of `tenant.ads_business_profiles`, as the reading job leaves it, for the tests
// of what deletes it on the staff side (Q41.2304 point 3).
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';

/** A word of the profile: it must be in no log line. */
export const WORD = 'Zeppelin Cycles';
const LOCATION = '4711000000000000001';

async function inTenant(tenantId: string, text: string, params: unknown[]) {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = await c.query(text, params);
    await c.query('commit');
    return rows;
  });
}

/** Every tenant has the same location. */
export const putProfile = (tenantId: string) =>
  inTenant(
    tenantId,
    `insert into tenant.ads_business_profiles
       (tenant_id, connection_id, location_id, state, facts, read_at, tried_at)
     values ($1::uuid, $2::uuid, $3, 'ready', $4::jsonb, now(), now())`,
    [tenantId, newId(), LOCATION, JSON.stringify({ title: WORD })],
  );

/** The row as text, byte for byte; null when there is none. */
export async function profileOf(tenantId: string): Promise<string | null> {
  const [row] = await inTenant(
    tenantId,
    'select p::text as text from tenant.ads_business_profiles p where p.tenant_id = $1::uuid',
    [tenantId],
  );
  return row === undefined ? null : String(row.text);
}

/** The details of the tenant's audit rows of this deletion. */
export async function forgottenOf(tenantId: string): Promise<unknown[]> {
  const rows = await inTenant(
    tenantId,
    ['audit_log', 'audit_log_v2']
      .map(
        (table) => `select detail from tenant.${table}
          where tenant_id = $1::uuid and action = 'advertising.business_profile.forgotten'`,
      )
      .join(' union all '),
    [tenantId],
  );
  return rows.map((row) => row.detail);
}

export async function tenantWithProfile(status: 'active' | 'closed' = 'active'): Promise<string> {
  const { tenantId } = await createTestTenant({ status });
  await putProfile(tenantId);
  return tenantId;
}
