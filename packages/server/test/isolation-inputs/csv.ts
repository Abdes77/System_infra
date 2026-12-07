// Isolation inputs of `records.exportCsv` and `records.importCsv`: the record type both tenants
// share, then the type of tenant B alone, which tenant A's call must not reach. The import is a
// dry run of a file that holds only an id column, so the valid call changes nothing.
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
};
