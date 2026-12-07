// Isolation inputs of `me.*`.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'me.get': { input: () => undefined, swap: {} },
};
