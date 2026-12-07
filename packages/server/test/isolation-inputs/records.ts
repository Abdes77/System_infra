// Isolation inputs of `records.*`: every call names the record type both tenants share, so a
// record id of tenant B is a real record of that type, only in another tenant.
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'records.list': {
    input: (t) => ({ typeId: t.sharedTypeId, limit: 50 }),
    swap: { sharedTypeId: 'typeId' },
  },
  'records.get': {
    input: (t) => ({ typeId: t.sharedTypeId, id: t.recordId }),
    swap: { recordId: 'recordId', sharedTypeId: 'typeId' },
  },
  'records.totals': {
    input: (t) => ({ typeId: t.sharedTypeId, measures: [{ fn: 'count' }] }),
    swap: { sharedTypeId: 'typeId' },
  },
  'records.labels': {
    input: (t) => ({ typeId: t.sharedTypeId, ids: [t.recordId] }),
    swap: { recordId: 'recordId', sharedTypeId: 'typeId' },
  },
  'records.create': {
    input: (t) => ({ typeId: t.sharedTypeId, values: { [t.nameFieldId]: 'created by K1' } }),
    swap: { sharedTypeId: 'typeId', nameFieldId: 'fieldId' },
  },
  'records.update': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      id: t.recordId,
      expectedVersion: t.recordVersion,
      values: { [t.nameFieldId]: 'changed by K1' },
    }),
    swap: { recordId: 'recordId', sharedTypeId: 'typeId', nameFieldId: 'fieldId' },
  },
  'records.remove': {
    input: (t) => ({ typeId: t.sharedTypeId, id: t.spareRecordId, expectedVersion: 1 }),
    swap: { spareRecordId: 'recordId', sharedTypeId: 'typeId' },
  },
};
