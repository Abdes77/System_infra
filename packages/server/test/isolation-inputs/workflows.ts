// Isolation inputs of `workflows.*` (K1, docs/design/part-08.md section 5). `workflows.check`
// reads only the caller's own draft: a body on A's own record type, field and role is checked
// against A's draft, and the same body with B's type, field or role in their place names nothing
// A's draft holds, so the answer holds codes about unknown names at paths of the body (no id, no
// key, no label of B). The id of the workflow and of its step are fresh: a new workflow.
//
// The run procedures (T08ES11) take the world's workflow, run and record of T08ES03 and, swapped,
// B's: `runs` with B's workflow id lists nothing (A's tenant has no run of it); `runGet`, `cancel`
// and `retry` with B's run id are `NOT_FOUND` (no run of A's tenant); `start` with B's workflow id
// is `NOT_FOUND` (no published workflow of A) and with B's record id `FORBIDDEN` (A's store reads
// no record of B). The valid calls run in registry order: `cancel` ends A's run (or answers `0`
// once the decided approval of `approvals.decide` ended it), so the valid `retry` is `VALIDATION`
// `not_failed` (422): the run is not failed, and the id named A's run (B's is `NOT_FOUND`). The
// valid `start` starts a run of A's button workflow on A's record (`200`).
import { newId } from '@erp/db/id';
import type { ProcedureInputs, TenantIds } from './types.ts';

/** A record workflow on the tenant's own type and field that runs as its own role. */
const body = (t: TenantIds) => {
  const step = newId();
  return {
    name: { en: 'K1 check' },
    enabled: false,
    trigger: { kind: 'record', typeId: t.typeId, on: ['updated'], fields: [t.fieldId] },
    runAs: { kind: 'role', roleId: t.roleId },
    start: step,
    steps: [{ id: step, type: 'condition', when: { formula: 'x_own_field = "a"' } }],
  };
};

export const procedures: ProcedureInputs = {
  'workflows.check': {
    input: (t) => ({ id: newId(), body: body(t) }),
    swap: { typeId: 'typeId', fieldId: 'fieldId', roleId: 'roleId' },
  },
  'workflows.list': { input: () => undefined, swap: {} },
  'workflows.runs': {
    input: (t) => ({ workflowId: t.workflowId }),
    swap: { workflowId: 'workflowId' },
  },
  'workflows.runGet': {
    input: (t) => ({ runId: t.runId }),
    swap: { runId: 'runId' },
  },
  'workflows.cancel': {
    input: (t) => ({ runId: t.runId }),
    swap: { runId: 'runId' },
  },
  'workflows.retry': {
    input: (t) => ({ runId: t.runId }),
    swap: { runId: 'runId' },
    valid: [422],
  },
  'workflows.start': {
    input: (t) => ({ workflowId: t.workflowId, recordId: t.recordId, commandId: newId() }),
    swap: { workflowId: 'workflowId', recordId: 'recordId' },
  },
};
