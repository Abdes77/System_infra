// Isolation inputs of `audit.*`: the member of tenant B as the actor filter in place of A's. The
// filter names a user of another workspace, so the valid call of A answers a page without rows
// of B (an empty one when swapped).
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'audit.list': {
    input: (t) => ({ actorUserId: t.memberId, limit: 100 }),
    swap: { memberId: 'memberId' },
  },
};
