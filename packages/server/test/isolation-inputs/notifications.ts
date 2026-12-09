// Isolation inputs of `notifications.*`: notification ids of tenant B in place of A's. `list` and
// `test` carry no id; each answers only the caller's own rows of the request's tenant.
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
};
