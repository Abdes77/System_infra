// Isolation entries of the file jobs (packages/server/src/jobs/file-jobs.ts, step T03S16; see
// README.md).
//
// `files.scan` is queued by `files.uploadComplete` and by the sweep, so it is started by the event
// `job.files.scan { fileId }`: here A's uploaded attachment (the world's `attachmentFileId`, a
// real scan of A's bytes, unless its first scan ran already), and the same event naming B's
// attachment, B's attachment with B's tenant id beside it, and C's ids. The job reads the file
// row in the tenant it runs for only, asks the scanner for the object of that tenant's prefix
// (`t/<tenant id>/<file id>`, built by the store from the run's tenant) and writes through
// `getTenantDb` of that tenant, so B's file stays `scanning` with its bytes and C's rows stay as
// they are.
//
// `files.sweep` runs from its daily schedule without an event; here it is started by the event
// `job.files.sweep` of tenant A, once with A's ids and once each naming B's and C's. The job reads
// nothing of the event: it sweeps the files of the tenant it runs for, so B's and C's rows (and
// B's bytes) stay as they are.
import { objectStore } from '../../src/adapters/object-store.ts';
import type { JobInputs } from './types.ts';

/** Whether the store still holds B's attachment: what a scan or sweep of A must never remove. */
const bytesOfB = async ({ b }: { b: { tenantId: string; attachmentFileId: string } }) => {
  const store = objectStore();
  const stat = await store?.stat({ tenantId: b.tenantId, fileId: b.attachmentFileId });
  return { bStillStored: stat !== null && stat !== undefined };
};

export const jobs: JobInputs = {
  'files.scan': {
    events: ({ a, b, c }) => [
      { topic: 'job.files.scan', payload: { fileId: a.attachmentFileId } },
      { topic: 'job.files.scan', payload: { fileId: b.attachmentFileId } },
      { topic: 'job.files.scan', payload: { fileId: b.attachmentFileId, tenantId: b.tenantId } },
      { topic: 'job.files.scan', payload: { fileId: b.fileId } },
      { topic: 'job.files.scan', payload: { fileId: c.ownerId, tenantId: c.tenantId } },
    ],
    produced: async ({ b }) => {
      const { bStillStored } = await bytesOfB({ b });
      if (!bStillStored) throw new Error("files.scan of A removed B's bytes");
      return [];
    },
  },
  'files.sweep': {
    events: ({ a, b, c }) => [
      { topic: 'job.files.sweep', payload: { tenantId: a.tenantId } },
      { topic: 'job.files.sweep', payload: { tenantId: b.tenantId, fileId: b.attachmentFileId } },
      { topic: 'job.files.sweep', payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ b }) => {
      const { bStillStored } = await bytesOfB({ b });
      if (!bStillStored) throw new Error("files.sweep of A removed B's bytes");
      return [];
    },
  },
};
