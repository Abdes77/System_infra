// Isolation inputs of `notifications.*`: notification ids of tenant B in place of A's. `list` and
// `test` carry no id; each answers only the caller's own rows of the request's tenant. The
// preference procedures carry no id either: `prefs*` work on the caller's rows, `defaults*` on
// the request's tenant (grant `customize`).
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'notifications.list': { input: () => ({}), swap: {} },
  'notifications.markRead': {
    input: (t) => ({ ids: [t.notificationId], read: true }),
    swap: { notificationId: 'notificationId' },
  },
  'notifications.archive': {
    input: (t) => ({ ids: [t.notificationId] }),
    swap: { notificationId: 'notificationId' },
  },
  'notifications.test': { input: () => undefined, swap: {} },
  'notifications.prefsGet': { input: () => undefined, swap: {} },
  'notifications.prefsSet': {
    input: () => ({ kinds: [{ key: 'system.test', email: 'digest' }], digestHour: 8 }),
    swap: {},
  },
  'notifications.defaultsGet': { input: () => undefined, swap: {} },
  'notifications.defaultsSet': {
    input: () => ({ kinds: [{ key: 'system.test', email: 'digest' }] }),
    swap: {},
  },
};
