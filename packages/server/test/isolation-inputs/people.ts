// Isolation inputs of `people.*`: user ids of tenant B in place of A's.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'people.list': {
    input: (t) => ({ ids: [t.memberId, t.ownerId] }),
    swap: { memberId: 'memberId', ownerId: 'ownerId' },
  },
};
