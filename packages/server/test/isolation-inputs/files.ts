// Isolation inputs of the file procedures of part 03 (docs/design/part-03.md 4.4 and section 5).
// `files.uploadStart` takes no id: the key of the object is built by the store from the caller's
// tenant and a new file id. `files.uploadComplete` and `files.pending` take a file id: tenant B's
// attachment in place of A's is one case each. The valid call of `uploadComplete` needs an upload
// of A's owner that is still unfinished: its `prepare` starts one through `files.uploadStart` as
// A's owner and puts the bytes where the upload link puts them; the input of A's attachment then
// names that upload, and every other input (B's ids) names the id it was given.
import { createHash } from 'node:crypto';
import { localObjectStore } from '../../src/adapters/object-store.ts';
import type { ProcedureInputs } from './types.ts';

const BYTES = new TextEncoder().encode('an isolation upload');
const start = {
  name: 'isolation.txt',
  size: BYTES.byteLength,
  contentType: 'text/plain',
  sha256: createHash('sha256').update(BYTES).digest('hex'),
};

/** The attachment id of a tenant to the id of the unfinished upload its `prepare` started. */
const unfinished = new Map<string, string>();

export const procedures: ProcedureInputs = {
  'files.uploadStart': {
    input: () => start,
    swap: {},
  },
  'files.uploadComplete': {
    input: (t) => ({ fileId: unfinished.get(t.attachmentFileId) ?? t.attachmentFileId }),
    swap: { attachmentFileId: 'attachmentFileId' },
    prepare: async (call, t) => {
      const started = (await call('files.uploadStart', start)) as {
        status: number;
        data?: { fileId?: string };
      };
      const fileId = started.data?.fileId;
      if (started.status !== 200 || !fileId) {
        throw new Error(`files.uploadStart answered ${started.status}`);
      }
      const store = localObjectStore();
      if (!store) throw new Error('the isolation suite needs the local object store');
      // What the upload route of the link does with the bytes.
      await store.writeOnce({
        tenantId: t.tenantId,
        fileId,
        contentType: 'text/plain',
        bytes: BYTES,
      });
      unfinished.set(t.attachmentFileId, fileId);
    },
  },
  'files.pending': {
    input: (t) => ({ fileIds: [t.attachmentFileId] }),
    swap: { attachmentFileId: 'attachmentFileId' },
  },
};
