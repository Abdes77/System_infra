// Isolation inputs of the tenant's payment account (TWS9S03; autobuild/SPEC.md Q45.902). No input
// names a tenant or an account: both come from the host, so there is no id to swap. The world
// plants a `ready` account for each tenant, one the stand-in for Stripe does not know. The valid
// `connect` therefore disconnects A first (`prepare`) and makes a new account at the stand-in the
// suite starts; the valid `disconnect` closes the one A has by then. B's row stays as it is.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'payments.account.get': { input: () => undefined, swap: {} },
  'payments.account.connect': {
    input: () => ({ country: 'SE' }),
    swap: {},
    prepare: async (call) => {
      const res = await call('payments.account.disconnect');
      if (res.status !== 200) throw new Error(`payments.account.disconnect answered ${res.status}`);
    },
  },
  'payments.account.disconnect': { input: () => undefined, swap: {} },
};
