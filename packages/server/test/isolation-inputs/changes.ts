// Isolation inputs of `changes.*`. `changes.since` carries no id: the tenant is the host's and
// every read is a read transaction of the caller's own tenant, so there is nothing of tenant B to
// swap in. A cursor of B or a forged one is a case of packages/server/test/feed/since.test.ts.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'changes.since': { input: () => ({ cursor: null }), swap: {} },
};
