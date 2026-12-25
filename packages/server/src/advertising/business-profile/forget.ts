// Deletes every copy of a tenant's Business Profile, whatever its age (Q41.2304 point 3). A closed
// tenant has no jobs any more, so the staff side calls this: `tenants.close` and the hourly part
// `businessProfiles` of the lifecycle tick. It imports nothing of the connectors or the gate.
import { type Actor, getTenantDb } from '@erp/db';
import { forgetCopies } from './copies.ts';

/** One transaction on the admin role; true: something was deleted, false: nothing was there. */
export async function forgetBusinessProfile(tenantId: string, actor: Actor): Promise<boolean> {
  return forgetCopies({ db: getTenantDb(tenantId, 'admin'), actor, before: null });
}
