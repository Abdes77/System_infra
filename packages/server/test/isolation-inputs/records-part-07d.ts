// Isolation inputs of the record procedures of part 07, track D (docs/design/part-07.md section
// 5, T07D case 1; step T07DS09). `records.computed` names the record type both tenants share, so
// a record id of tenant B is a real record of that type, only in another tenant: B's id is absent
// from the answer, as an id the caller may not read. Both ids it takes are swapped, one case
// each: its record, and its type (for B's own type, which is no type of A). The attack case with
// unreadable ids of A and a control is `T07D attack 1` in `../isolation/formulas.test.ts`.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'records.computed': {
    input: (t) => ({ typeId: t.sharedTypeId, ids: [t.recordId] }),
    swap: { recordId: 'recordId', sharedTypeId: 'typeId' },
  },
};
