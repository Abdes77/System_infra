// Isolation inputs of `tenants.*` (on `app.<domain>`): tenant B's id in place of A's. The hand-off
// also takes the workspace's `host` (B's host with A's id is not found) and a `next` path.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'tenants.mine': { input: () => undefined, swap: {} },
  'tenants.handoff': {
    input: (t) => ({ tenantId: t.tenantId, host: t.host, next: '/' }),
    swap: { tenantId: 'tenantId', host: 'host' },
  },
};
