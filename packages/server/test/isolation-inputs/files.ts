// Isolation inputs of the file procedures of part 03 (docs/design/part-03.md 4.4 and section 5).
// Every swapped id is one tenant B's owner could use in B, so a refusal is the tenant boundary's
// and not the state of the file (T03S21):
// - `files.uploadStart` takes no id: the key of the object is built by the store from the caller's
//   tenant and a new file id.
// - `files.uploadComplete` takes the id of an unfinished upload: B's (`uploadingFileId`, its bytes
//   stored, which B's owner could complete) in place of A's. The valid call needs an upload of A's
//   owner that is still unfinished: its `prepare` starts one through `files.uploadStart` as A's
//   owner and puts the bytes where the upload link puts them; the input of A's `uploadingFileId`
//   then names that upload, and every other input (B's ids) names the id it was given.
// - `files.pending` takes the ids of the owner's files no record holds: B's unfinished and B's
//   completed but unscanned upload in place of A's (B's owner gets both listed).
// - `files.info` and `files.download` (T03S17) name a record, its type, its attachment field and
//   (for download) a file: B's record, B's own type, B's own field and B's attachment in place of
//   A's are one case each. Each record holds its tenant's attachment, `clean` in both (the world
//   writes the scanner's verdict), so B's owner would get a link for B's ids.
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

/** The ids a call of `files.info` and `files.download` swaps: record, type, field (and file). */
const recordSwap = {
  recordId: 'recordId',
  sharedTypeId: 'typeId',
  attachmentFieldId: 'fieldId',
} as const;

/** The `uploadingFileId` of a tenant to the id of the unfinished upload its `prepare` started. */
const unfinished = new Map<string, string>();

export const procedures: ProcedureInputs = {
  'files.uploadStart': {
    input: () => start,
    swap: {},
  },
  'files.uploadComplete': {
    input: (t) => ({ fileId: unfinished.get(t.uploadingFileId) ?? t.uploadingFileId }),
    swap: { uploadingFileId: 'uploadingFileId' },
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
      unfinished.set(t.uploadingFileId, fileId);
    },
  },
  'files.pending': {
    input: (t) => ({ fileIds: [t.uploadingFileId, t.unscannedFileId] }),
    swap: { uploadingFileId: 'uploadingFileId', unscannedFileId: 'unscannedFileId' },
  },
  'files.info': {
    input: (t) => ({ typeId: t.sharedTypeId, recordId: t.recordId, fieldId: t.attachmentFieldId }),
    swap: recordSwap,
  },
  'files.download': {
    input: (t) => ({
      typeId: t.sharedTypeId,
      recordId: t.recordId,
      fieldId: t.attachmentFieldId,
      fileId: t.attachmentFileId,
    }),
    swap: { ...recordSwap, attachmentFileId: 'attachmentFileId' },
  },
};
