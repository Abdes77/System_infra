// Isolation inputs of `staffAccess.*`: the staff access row of tenant B as the cursor in place of
// A's. A's own row is the last of its list, so the valid call answers an empty page.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'staffAccess.list': {
    input: (t) => ({ cursor: t.staffAccessId, limit: 100 }),
    swap: { staffAccessId: 'staffAccessId' },
  },
};
