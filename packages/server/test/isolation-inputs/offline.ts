// Isolation inputs of `offline.*` (T21BS02, the settings and the working sets). The settings carry
// no tenant id: the tenant is the host's. `settingsSet` names a role and the working-set
// procedures a record type of tenant A alone; tenant B's ids in their place are refused
// (`unknown_role`, `unknown_type`) or, for a removal, change nothing.
// T21BS03: the member's procedures. `policy`, `devices` and `devicesAll` take no input; `enroll`
// first makes the owner eligible (offline use allowed for every member: `settingsSet`'s own input
// names a role the owner does not hold); `deviceRevoke` names the owner's device, and tenant B's
// device in its place is `NOT_FOUND`.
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
  'offline.policy': { input: () => undefined, swap: {} },
  'offline.enroll': {
    input: () => ({ label: 'K1 device' }),
    swap: {},
    prepare: async (call) => {
      const r = await call('offline.settingsSet', { allowed: true, maxDays: 3, roleIds: null });
      if (r.status !== 200) throw new Error(`offline.settingsSet answered ${r.status}`);
    },
  },
  'offline.devices': { input: () => undefined, swap: {} },
  'offline.devicesAll': { input: () => undefined, swap: {} },
  'offline.deviceRevoke': {
    input: (t) => ({ deviceId: t.offlineDeviceId }),
    swap: { offlineDeviceId: 'offlineDeviceId' },
  },
};
