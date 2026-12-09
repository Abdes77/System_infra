// Isolation entries of the record jobs (packages/server/src/jobs/record-jobs.ts; see README.md).
// `records.commands.sweep` runs from its daily schedule without an event; here it is started by
// the event `job.records.commands.sweep` of tenant A, once with A's ids and once each naming B's
// and C's. The job reads nothing of the event: it sweeps the command log of the tenant it runs
// for, so B's and C's rows must stay as they are.
import type { JobInputs } from './types.ts';

export const jobs: JobInputs = {
  'records.commands.sweep': {
    events: ({ a, b, c }) => [
      { topic: 'job.records.commands.sweep', payload: { tenantId: a.tenantId } },
      { topic: 'job.records.commands.sweep', payload: { tenantId: b.tenantId } },
      { topic: 'job.records.commands.sweep', payload: { tenantId: c.tenantId } },
    ],
  },
};
