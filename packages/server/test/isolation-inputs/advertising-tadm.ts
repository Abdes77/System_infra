// Isolation inputs of `advertising.details.*` (TADM, Q41.1265). Neither procedure takes an id: the
// workspace is that of the host alone, so nothing can be swapped; that no answer holds anything of
// another workspace is also proven in test/advertising/managed/details-procedures.test.ts.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'advertising.details.get': { input: () => undefined, swap: {} },
  'advertising.details.set': {
    input: (t) => ({ values: { legal_name: `${t.subdomain} GmbH`, trade: 'bakery' } }),
    swap: {},
  },
};
