// Isolation inputs of `shell.*`: the input carries the key of a module, no id; the tenant comes from
// the host. The isolation plan holds every tenant key, so the one module that is sold apart is open
// for A and the answer is "not found", as for every module that is not locked. What a locked module
// answers in two workspaces is tested in packages/server/test/shell/module.test.ts.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'shell.module': { input: () => ({ key: 'domain' }), swap: {}, valid: [404] },
};
