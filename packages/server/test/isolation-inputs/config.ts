// Isolation inputs of `config.*`: the configuration of the signed-in member's tenant.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'config.resolved': { input: () => undefined, swap: {} },
};
