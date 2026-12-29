// Isolation inputs of `assistantFiles.*` (TAS9S04): the one id is the file, B's in place of A's.
// The world's `assistantFileId` is a clean upload of the owner that no record holds, handed to the
// assistant and read (its name and its line carry the tenant's mark), so B's owner would get all
// three answers for B's: a refusal is the tenant boundary's and not the state of the file. The
// valid `remove` takes A's row away; `prepare` puts it back, also when a call is made again.
import { seedAssistantFiles } from '../isolation/world.ts';
import type { ProcedureEntry, ProcedureInputs } from './types.ts';

const byFile: ProcedureEntry = {
  input: (t) => ({ fileId: t.assistantFileId }),
  swap: { assistantFileId: 'assistantFileId' },
  prepare: async (_call, t) => {
    await seedAssistantFiles(t.tenantId, t.subdomain, t.ownerId, t);
  },
};

export const procedures: ProcedureInputs = {
  'assistantFiles.add': byFile,
  'assistantFiles.get': byFile,
  'assistantFiles.remove': byFile,
};
