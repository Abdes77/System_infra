// Isolation inputs of `device.*`. The settings procedures carry no id: the tenant is the host's,
// so there is nothing of tenant B to swap in. `device.open` carries no id either: its key and
// store id come from the server's session, and an index sealed under another tenant's session
// is attack case T13A 1 (packages/server/test/device/open.test.ts).
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'device.open': { input: () => ({ storeId: null, index: null }), swap: {} },
  'device.settingsGet': { input: () => undefined, swap: {} },
  'device.settingsSet': { input: () => ({ mode: 'device' }), swap: {} },
};
