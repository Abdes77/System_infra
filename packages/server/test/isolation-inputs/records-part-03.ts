// Isolation inputs of the record procedures of part 03 (docs/design/part-03.md section 5): each
// names the record type both tenants share, so a record id of tenant B is a real record of that
// type, only in another tenant.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'records.history': {
    input: (t) => ({ typeId: t.sharedTypeId, id: t.recordId, limit: 25 }),
    swap: { recordId: 'recordId', sharedTypeId: 'typeId' },
  },
  // `uniqueStatus` names the type: B's own type is no type of A. `uniqueRecheck` names the field:
  // B's own field is no unique field of A (the shared field has the same id in both tenants).
  'records.uniqueStatus': {
    input: (t) => ({ typeId: t.sharedTypeId }),
    swap: { sharedTypeId: 'typeId' },
  },
  'records.uniqueRecheck': {
    input: (t) => ({ fieldId: t.uniqueFieldId }),
    swap: { uniqueFieldId: 'fieldId' },
  },
};
