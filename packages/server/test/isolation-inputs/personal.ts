// Isolation inputs of `personal.*` (K1, docs/design/part-47.md section 9, row 1): the own fields and
// own values of A's owner, with an id of B in place of A's: B's field and B's record are NOT_FOUND
// or an unknown field, B's own type is an unknown type. A colleague of the same workspace is the
// matter of `../personal/matrix.test.ts`. `restore` comes behind `remove`, so in registry order it
// takes back what that call took away.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'personal.fields.list': {
    input: (t) => ({ typeId: t.sharedTypeId }),
    swap: {},
  },
  'personal.fields.create': {
    input: (t) => ({
      typeId: t.typeId,
      label: `${t.subdomain} mark`,
      type: 'choice',
      options: [{ label: `${t.subdomain} now` }, { label: `${t.subdomain} later` }],
      commandId: newId(),
    }),
    swap: { typeId: 'typeId' },
  },
  'personal.fields.update': {
    input: (t) => ({ id: t.personalFieldId, label: `${t.subdomain} renamed`, position: 1 }),
    swap: { personalFieldId: 'personalFieldId' },
  },
  'personal.fields.remove': {
    input: (t) => ({ id: t.sparePersonalFieldId }),
    swap: { sparePersonalFieldId: 'sparePersonalFieldId' },
  },
  'personal.fields.restore': {
    input: (t) => ({ id: t.sparePersonalFieldId }),
    swap: { sparePersonalFieldId: 'sparePersonalFieldId' },
  },
  'personal.values.get': {
    input: (t) => ({ typeId: t.sharedTypeId, recordIds: [t.recordId] }),
    swap: { recordId: 'recordId' },
  },
  'personal.values.set': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      recordId: t.recordId,
      values: { [t.personalFieldId]: `${t.subdomain} written` },
    }),
    swap: { recordId: 'recordId', personalFieldId: 'personalFieldId' },
  },
};
