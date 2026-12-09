// Isolation inputs of the file procedures of part 03 (docs/design/part-03.md 4.4 and section 5).
// `files.uploadStart` takes no id: the key of the object is built by the store from the caller's
// tenant and a new file id. `files.uploadComplete` and `files.pending` take a file id: tenant B's
// attachment in place of A's is one case each. The valid call of `uploadComplete` needs an upload
// of A's owner that is still unfinished: its `prepare` starts one through `files.uploadStart` as
// A's owner and puts the bytes where the upload link puts them; the input of A's attachment then
// names that upload, and every other input (B's ids) names the id it was given.
// `files.info` and `files.download` (T03S17) name a record, its type, its attachment field and (for
// download) a file: B's record, B's own type, B's own field and B's attachment in place of A's are
// one case each. A's record holds A's attachment (the world attached it); the valid download needs
// a `clean` file, so its `prepare` writes the scanner's `clean` verdict on A's file, as the job
// `files.scan` does.
import { createHash } from 'node:crypto';
import { withConn } from '@erp/db/testing';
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
    prepare: async (_call, t) => {
      // The verdict of the scanner, as `files.scan` writes it.
      await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
        await c.query(
          `update tenant.file_objects set status = 'clean', scanned_at = now()
            where tenant_id = $1::uuid and id = $2::uuid and status = 'scanning'`,
          [t.tenantId, t.attachmentFileId],
        );
        await c.query('commit');
      });
    },
  },
};
