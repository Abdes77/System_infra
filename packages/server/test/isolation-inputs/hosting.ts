// Isolation inputs of `hosting.*`: no input carries an id; the tenant comes from the host.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'hosting.notice': { input: () => undefined, swap: {} },
};
