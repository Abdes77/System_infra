// Isolation inputs of `signup.*` (on `app.<domain>`): a signup of tenant B's owner in place of A's.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'signup.regions': { input: () => undefined, swap: {} },
  'signup.start': {
    input: () => ({ workspaceName: 'K1 isolation', subdomain: `k1s${newId().slice(-12)}` }),
    swap: {},
  },
  // A plan, a code and a number of seats: no id of a tenant, a signup or a user.
  'signup.terms': { input: () => ({ seats: 2 }), swap: {} },
  // A's own signup has no code: the valid call answers `ok: false`; B's signup is "not found".
  'signup.verify': {
    input: (t) => ({ signupId: t.signupId, code: '000000' }),
    swap: { signupId: 'signupId' },
  },
  'signup.status': {
    input: (t) => ({ signupId: t.signupId }),
    swap: { signupId: 'signupId' },
  },
};
