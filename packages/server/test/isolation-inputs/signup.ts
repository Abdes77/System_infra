// Isolation inputs of `signup.*` (on `app.<domain>`): a signup of tenant B's owner in place of A's.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'signup.start': {
    input: () => ({ workspaceName: 'K1 isolation', subdomain: `k1s${newId().slice(-12)}` }),
    swap: {},
  },
  'signup.status': {
    input: (t) => ({ signupId: t.signupId }),
    swap: { signupId: 'signupId' },
  },
};
