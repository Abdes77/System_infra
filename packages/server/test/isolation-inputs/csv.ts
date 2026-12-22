// Isolation inputs of `records.exportCsv` and `records.importCsv`: the record type both tenants
// share, then the type of tenant B alone, which tenant A's call must not reach. The import is a
// dry run of a file that holds only an id column, so the valid call changes nothing.
// `records.importStart` stores the same file for the job (tenant A's import, never B's);
// `importStatus` and `importCancel` take the world's import of the owner (`importId`), and B's id
// in its place is `NOT_FOUND`.
import { newId } from '@erp/db/id';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'records.exportCsv': {
    input: (t) => ({ typeId: t.sharedTypeId }),
    swap: { sharedTypeId: 'typeId' },
  },
  'records.importCsv': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      mode: 'upsert',
      dryRun: true,
      csv: `id\r\n${t.recordId}\r\n${newId()}\r\n`,
    }),
    swap: { sharedTypeId: 'typeId', recordId: 'recordId' },
  },
  'records.importStart': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      mode: 'upsert',
      csv: `id\r\n${t.recordId}\r\n${newId()}\r\n`,
    }),
    swap: { sharedTypeId: 'typeId', recordId: 'recordId' },
  },
  'records.importStatus': {
    input: (t) => ({ importId: t.importId }),
    swap: { importId: 'importId' },
  },
  'records.importCancel': {
    input: (t) => ({ importId: t.importId }),
    swap: { importId: 'importId' },
  },
};
