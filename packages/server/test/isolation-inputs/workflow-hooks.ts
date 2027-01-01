// Isolation inputs of `workflowHooks.*` (K1, docs/design/part-08.md section 5): the world's
// workflow and hook of T08ES03 and, swapped, B's. `list` with B's workflow id lists nothing (the
// rows are read in A's tenant only); `create` with B's workflow id is `NOT_FOUND` (it is no
// workflow of A's published configuration); `rotate` and `remove` with B's hook id are
// `NOT_FOUND` and leave B's row as it is. The world's workflow is a button workflow, so the valid
// `create` as A is `NOT_FOUND` too (only a published webhook workflow takes an endpoint; its `200`
// is proven in packages/server/test/procedures/workflow-hooks.test.ts), and so is the valid `rotate`:
// that A renews its own address while B cannot is K1 case 9 of
// packages/server/test/isolation/workflows.test.ts.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'workflowHooks.list': {
    input: (t) => ({ workflowId: t.workflowId }),
    swap: { workflowId: 'workflowId' },
  },
  'workflowHooks.create': {
    input: (t) => ({ id: newId(), workflowId: t.workflowId }),
    swap: { workflowId: 'workflowId' },
    valid: [404],
  },
  'workflowHooks.rotate': {
    input: (t) => ({ id: t.hookId }),
    swap: { hookId: 'hookId' },
    valid: [404],
  },
  'workflowHooks.remove': {
    input: (t) => ({ id: t.hookId }),
    swap: { hookId: 'hookId' },
  },
};
