// Isolation inputs of `tenants.*` (on `app.<domain>`): tenant B's id in place of A's.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'tenants.mine': { input: () => undefined, swap: {} },
  'tenants.handoff': {
    input: (t) => ({ tenantId: t.tenantId }),
    swap: { tenantId: 'tenantId' },
  },
};
