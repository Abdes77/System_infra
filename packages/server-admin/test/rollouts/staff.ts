// The staff member the rollouts of a test file run for: a row in the staff table. Without one nothing is
// upgraded in their name (`STARTER_GONE`, src/fleet/rollouts/waves.ts).
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { staffAuditScope } from '../../src/audit.ts';
import { writeStaffUserRow } from '../../src/auth/index.ts';
import type { AdminContext } from '../../src/procedures/base.ts';

/** A request of the staff member, as `rollbackRollout` gets it; `staffTask`: a repeated one. */
export function requestOf(staffId: string, staffTask?: string): AdminContext {
  const requestId = `req-${newId()}`;
  return {
    requestId,
    staff: { staffId, roleKey: 'owner', secondFactor: true, signedInAt: new Date() },
    permissions: ['upgrades.run'],
    audit: staffAuditScope({ staffId, procedure: 'rollouts.rollback', input: {}, requestId }),
    ...(staffTask === undefined ? {} : { staffTask }),
  };
}

/** Adds an active staff user with this id, who may run upgrades. */
export async function addRolloutStaff(staffId: string, roleKey = 'owner'): Promise<void> {
  const user = {
    id: staffId,
    name: 'Rollout test',
    email: `rollout-${staffId}@example.test`,
    roleKey,
    twoFactor: false,
  };
  await withConn('admin', 'platform', (tx) => writeStaffUserRow(tx, user, 'refuse'));
}
