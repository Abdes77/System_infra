// The staff member the rollouts of a test file run for: a row in the staff table. Without one nothing is
// upgraded in their name (`STARTER_GONE`, src/fleet/rollouts/waves.ts).
import { withConn } from '@erp/db/testing';
import { writeStaffUserRow } from '../../src/auth/index.ts';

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
