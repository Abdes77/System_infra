// Isolation inputs of `approvals.*` (K1, docs/design/part-08.md section 5, cases 5 and 6): the
// world's approval of T08ES03 (A's owner is its one assignee) and, swapped, B's. `list` carries
// no id: it answers only the caller's own assignments in the request's tenant. `get` and `decide`
// with B's approval id answer `NOT_FOUND`: the id names no approval of A's tenant. The valid
// `decide` approves A's approval; the same decision again by the same assignee answers the
// current state, so a second valid call (another stage of the billing matrix) answers it too.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'approvals.list': { input: () => ({ filter: 'open' }), swap: {} },
  'approvals.get': {
    input: (t) => ({ id: t.approvalId }),
    swap: { approvalId: 'approvalId' },
  },
  'approvals.decide': {
    input: (t) => ({ id: t.approvalId, decision: 'approve', commandId: newId() }),
    swap: { approvalId: 'approvalId' },
  },
};
