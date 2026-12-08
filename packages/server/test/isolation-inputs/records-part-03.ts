// Isolation inputs of the record procedures of part 03 (docs/design/part-03.md section 5): each
// names the record type both tenants share, so a record id of tenant B is a real record of that
// type, only in another tenant.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'records.history': {
    input: (t) => ({ typeId: t.sharedTypeId, id: t.recordId, limit: 25 }),
    swap: { recordId: 'recordId', sharedTypeId: 'typeId' },
  },
};
