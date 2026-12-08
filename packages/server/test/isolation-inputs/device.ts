// Isolation inputs of `device.*`. The settings procedures carry no id: the tenant is the host's,
// so there is nothing of tenant B to swap in.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'device.settingsGet': { input: () => undefined, swap: {} },
  'device.settingsSet': { input: () => ({ mode: 'device' }), swap: {} },
};
