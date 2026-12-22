// Isolation inputs of `design.*` (TDSNS08). The settings procedures carry no id: the tenant is the
// host's, so there is nothing of tenant B to swap in.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'design.settingsGet': { input: () => undefined, swap: {} },
  'design.settingsSet': { input: () => ({ pack: 'default' }), swap: {} },
};
