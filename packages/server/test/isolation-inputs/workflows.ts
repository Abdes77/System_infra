// Isolation inputs of `workflows.*` (K1, docs/design/part-08.md section 5). `workflows.check`
// reads only the caller's own draft: a body on A's own record type, field and role is checked
// against A's draft, and the same body with B's type, field or role in their place names nothing
// A's draft holds, so the answer holds codes about unknown names at paths of the body (no id, no
// key, no label of B). The id of the workflow and of its step are fresh: a new workflow.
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
};
