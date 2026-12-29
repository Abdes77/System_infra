// The isolation entry of `assistant.files.sweep` (TAS9S04; see README.md). It runs from its daily
// schedule without an event; here it is started by the event `job.assistant.files.sweep` of tenant
// A, once with A's id and once each naming B's rows and C. The job reads nothing of the event: it
// sweeps the rows of the tenant it runs for, so A's expired row goes and B's identical one stays
// (the case compares every row of B), which `produced` proves of A, the control.
import { asTableOwner } from '../isolation/world.ts';
import type { JobInputs } from './types.ts';

export const jobs: JobInputs = {
  'assistant.files.sweep': {
    events: ({ a, b, c }) => [
      { topic: 'job.assistant.files.sweep', payload: { tenantId: a.tenantId } },
      {
        topic: 'job.assistant.files.sweep',
        payload: { tenantId: b.tenantId, fileId: b.expiredAssistantFileId },
      },
      { topic: 'job.assistant.files.sweep', payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a }) => {
      const left = await asTableOwner(
        a.tenantId,
        'select file_id::text as id from tenant.assistant_files where file_id = any($1::uuid[])',
        [[a.expiredAssistantFileId, a.assistantFileId]],
      );
      if (left.length !== 1 || left[0]?.id !== a.assistantFileId) {
        throw new Error(`assistant.files.sweep did not sweep A's rows: ${JSON.stringify(left)}`);
      }
      return [];
    },
  },
};
