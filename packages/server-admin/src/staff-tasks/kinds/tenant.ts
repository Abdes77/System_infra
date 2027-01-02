// The tenant of a kind whose input names it (track T12H).
import { authDb } from '@erp/db';
import { contractErrors } from '../errors.ts';

/**
 * The tenant `tenantId` when the platform knows it, else `NOT_FOUND`: what a request asks before it makes
 * a task, and the `tenantOf` of the kinds, for a tenant that went while the task waited.
 */
export async function knownTenant({ tenantId }: { tenantId: string }): Promise<string> {
  const known = await authDb('admin').query(
    'select 1 as one from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (known.length === 0) throw contractErrors.NOT_FOUND();
  return tenantId;
}

/** The tenant of the task, whose log has the row: the work of a kind opens this one and no other. */
export function loggedTenant({ tenantId }: { tenantId: string | null }): string {
  if (tenantId === null) throw new TypeError('a staff task about a tenant names none');
  return tenantId;
}
