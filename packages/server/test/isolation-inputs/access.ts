// Isolation inputs of `access.*`: a member and a record of tenant B in place of A's.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'access.explain': {
    input: (t) => ({ userId: t.memberId, typeId: t.sharedTypeId, recordId: t.recordId }),
    swap: { memberId: 'memberId', recordId: 'recordId' },
  },
};
