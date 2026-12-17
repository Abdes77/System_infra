// Isolation inputs of `offline.*` (T21BS02, the settings and the working sets). The settings carry
// no tenant id: the tenant is the host's. `settingsSet` names a role and the working-set
// procedures a record type of tenant A alone; tenant B's ids in their place are refused
// (`unknown_role`, `unknown_type`) or, for a removal, change nothing.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'offline.settingsGet': { input: () => undefined, swap: {} },
  'offline.settingsSet': {
    input: (t) => ({ allowed: true, maxDays: 3, roleIds: [t.roleId] }),
    swap: { roleId: 'roleId' },
  },
  'offline.workingSetSet': {
    input: (t) => ({ typeId: t.typeId, filter: null, maxRows: 100 }),
    swap: { typeId: 'typeId' },
  },
  'offline.workingSetRemove': {
    input: (t) => ({ typeId: t.typeId }),
    swap: { typeId: 'typeId' },
  },
};
