// Isolation inputs of `limits.*`: no input carries an id; the tenant comes from the host.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'limits.status': { input: () => undefined, swap: {} },
};
