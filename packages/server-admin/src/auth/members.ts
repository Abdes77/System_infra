// Membership of a tenant as the staff API reads it (step S070): the client sign-in instance keeps
// members in `auth.member`, whose organization id is the tenant id. The staff API asks on its own
// admin-role connection, inside the transaction of the procedure that relies on the answer.
import type { SqlRunner } from '@erp/db';

/** True when the user is a member of the tenant's organization. */
export async function isTenantMember(
  conn: SqlRunner,
  tenantId: string,
  userId: string,
): Promise<boolean> {
  const rows = await conn.query(
    'select 1 from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
    [tenantId, userId],
  );
  return rows.length > 0;
}
