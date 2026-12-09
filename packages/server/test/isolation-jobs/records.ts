// Isolation entries of the record jobs (packages/server/src/jobs/record-jobs.ts; see README.md).
// `records.commands.sweep` runs from its daily schedule without an event; here it is started by
// the event `job.records.commands.sweep` of tenant A, once with A's ids and once each naming B's
// and C's. The job reads nothing of the event: it sweeps the command log of the tenant it runs
// for, so B's and C's rows must stay as they are.
//
// `records.links.apply` takes `record.deleted { typeId, id }` (or `{ typeId, recordId }`): here
// events of tenant A naming A's records of the shared type, and the same events with each id
// swapped on its own (B's record with A's type, B's own type with A's record, both, the
// `recordId` form) and C's ids. B's shared type has the same id as A's, so B's record ids are the
// only thing that differs there. The job applies the delete rules only to a deleted record of the
// tenant it runs for and writes only through `getTenantDb` of that tenant, so B's and C's rows
// stay as they are. (A delete of A that the job really carries out, next to the same events naming
// B's deleted record, is `T03 attack 7` in `../isolation/part-03.test.ts`.)
//
// `records.unique.build` is started by `enqueueJob` after a publish, so by the event
// `job.records.unique.build { fieldId }`: here A's unique field (the world's `x_code`, a real
// build), a field of A that is not unique, and the same naming B's own field, B's unique field
// (the same id as A's) and C's ids. The job reads the state row and keys of the field in the
// tenant it runs for only.
//
// `records.number.fill` is started by `enqueueJob` after a publish, so by the event
// `job.records.number.fill { fieldId }`: here A's numbered field (the world's `x_number`), a field
// of A that is not numbered, and the same naming B's own field, B's numbered field (the same id
// as A's) and C's ids. The job numbers the records of the tenant it runs for and takes the counter
// row of that tenant only (the primary key of the counters starts with the tenant id), so B's and
// C's rows stay as they are.
//
// `records.fields.reconcile` takes `config.published { version, source }` of tenant A, which every
// publish, rollback and upgrade emits: here A's version, and the same event naming B's version
// (B has versions A does not have) and C's ids. The job reads no id of the event: it compares the
// published schema of the tenant it runs for with that tenant's state rows, so B's and C's rows
// stay as they are.
import type { JobInputs } from './types.ts';

export const jobs: JobInputs = {
  'records.commands.sweep': {
    events: ({ a, b, c }) => [
      { topic: 'job.records.commands.sweep', payload: { tenantId: a.tenantId } },
      { topic: 'job.records.commands.sweep', payload: { tenantId: b.tenantId } },
      { topic: 'job.records.commands.sweep', payload: { tenantId: c.tenantId } },
    ],
  },
  'records.links.apply': {
    events: ({ a, b, c }) => [
      { topic: 'record.deleted', payload: { typeId: a.sharedTypeId, id: a.recordId, version: 2 } },
      {
        topic: 'record.deleted',
        payload: { typeId: a.sharedTypeId, id: a.spareRecordId, version: 2 },
      },
      { topic: 'record.deleted', payload: { typeId: b.sharedTypeId, id: b.recordId, version: 2 } },
      {
        topic: 'record.deleted',
        payload: { typeId: b.sharedTypeId, id: b.spareRecordId, version: 2 },
      },
      {
        topic: 'record.deleted',
        payload: { typeId: a.sharedTypeId, recordId: b.recordId, version: 2 },
      },
      { topic: 'record.deleted', payload: { typeId: b.typeId, id: a.recordId, version: 2 } },
      { topic: 'record.deleted', payload: { typeId: b.typeId, id: b.spareRecordId, version: 2 } },
      { topic: 'record.deleted', payload: { typeId: c.tenantId, id: c.ownerId, version: 2 } },
    ],
  },
  'records.unique.build': {
    events: ({ a, b, c }) => [
      { topic: 'job.records.unique.build', payload: { fieldId: a.uniqueFieldId } },
      { topic: 'job.records.unique.build', payload: { fieldId: a.fieldId } },
      { topic: 'job.records.unique.build', payload: { fieldId: b.fieldId } },
      { topic: 'job.records.unique.build', payload: { fieldId: b.uniqueFieldId } },
      { topic: 'job.records.unique.build', payload: { fieldId: c.ownerId } },
    ],
  },
  'records.number.fill': {
    events: ({ a, b, c }) => [
      { topic: 'job.records.number.fill', payload: { fieldId: a.numberFieldId } },
      { topic: 'job.records.number.fill', payload: { fieldId: a.nameFieldId } },
      { topic: 'job.records.number.fill', payload: { fieldId: b.fieldId } },
      { topic: 'job.records.number.fill', payload: { fieldId: b.numberFieldId } },
      { topic: 'job.records.number.fill', payload: { fieldId: c.ownerId } },
    ],
  },
  'records.fields.reconcile': {
    events: ({ a, b, c }) => [
      { topic: 'config.published', payload: { version: a.version, source: 'publish' } },
      { topic: 'config.published', payload: { version: b.version, source: 'rollback' } },
      { topic: 'config.published', payload: { version: b.latestVersion, source: 'upgrade' } },
      { topic: 'config.published', payload: { version: 1, source: c.tenantId } },
    ],
  },
};
