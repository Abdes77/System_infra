// Isolation input of `records.search`: a search over the record type both tenants share, then
// over the type of tenant B alone, which tenant A's call must not reach.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'records.search': {
    input: (t) => ({ query: 'a', typeIds: [t.sharedTypeId], limit: 10 }),
    swap: { sharedTypeId: 'typeId' },
  },
};
