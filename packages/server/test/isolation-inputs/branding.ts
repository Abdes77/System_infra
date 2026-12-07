// Isolation inputs of `branding.*`: public, the tenant comes from the host.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'branding.get': { input: () => undefined, swap: {} },
};
