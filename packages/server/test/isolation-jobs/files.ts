// Isolation entries of the file jobs (packages/server/src/jobs/file-jobs.ts, step T03S16; see
// README.md). Each entry has a control: the job must do A's own work in the same run, so B's
// unchanged rows and bytes are the boundary's and not a job that did nothing (T03S21).
//
// `files.scan` is queued by `files.uploadComplete` and by the sweep, so it is started by the event
// `job.files.scan { fileId }`: here A's completed upload whose scan was never queued (the world's
// `unscannedFileId`, a real scan of A's bytes that must end `clean`), and the same event naming
// B's unscanned upload (which a scan in B would settle), B's with B's tenant id beside it, B's
// attachment, B's logo and C's ids. The job reads the file row in the tenant it runs for only,
// asks the scanner for the object of that tenant's prefix (`t/<tenant id>/<file id>`, built by
// the store from the run's tenant) and writes through `getTenantDb` of that tenant, so B's file
// stays `scanning` with its bytes and C's rows stay as they are.
//
// `files.sweep` runs from its daily schedule without an event; here it is started by the event
// `job.files.sweep` of tenant A, once with A's ids and once each naming B's and C's. The job reads
// nothing of the event: it sweeps the files of the tenant it runs for, so A's stale file (the
// world's `staleFileId`, clean, two days old, held by no record) loses its bytes and B's identical
// file keeps its row and its bytes.
import { withConn } from '@erp/db/testing';
import { objectStore } from '../../src/adapters/object-store.ts';
import type { TenantIds } from '../isolation-inputs/types.ts';
import type { JobInputs } from './types.ts';

/** Whether the store holds the object of `fileId` under the prefix of `tenantId`. */
const stored = async (tenantId: string, fileId: string): Promise<boolean> => {
  const stat = await objectStore()?.stat({ tenantId, fileId });
  return stat !== null && stat !== undefined;
};

/** The status of a file of tenant `t` and whether its bytes are marked removed. */
async function fileRow(
  t: TenantIds,
  fileId: string,
): Promise<{ status: string; deleted: boolean }> {
  const rows = await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const found = await c.query(
      `select status, deleted_at is not null as deleted from tenant.file_objects
        where id = $1::uuid`,
      [fileId],
    );
    await c.query('commit');
    return found;
  });
  const row = rows[0];
  if (!row) throw new Error(`no file ${fileId} in tenant ${t.subdomain}`);
  return { status: String(row.status), deleted: row.deleted === true };
}

export const jobs: JobInputs = {
  'files.scan': {
    events: ({ a, b, c }) => [
      { topic: 'job.files.scan', payload: { fileId: a.unscannedFileId } },
      { topic: 'job.files.scan', payload: { fileId: b.unscannedFileId } },
      { topic: 'job.files.scan', payload: { fileId: b.unscannedFileId, tenantId: b.tenantId } },
      { topic: 'job.files.scan', payload: { fileId: b.attachmentFileId } },
      { topic: 'job.files.scan', payload: { fileId: b.fileId } },
      { topic: 'job.files.scan', payload: { fileId: c.ownerId, tenantId: c.tenantId } },
    ],
    produced: async ({ a, b }) => {
      // Control: A's own upload was scanned in this run and is clean, its bytes kept.
      const mine = await fileRow(a, a.unscannedFileId);
      if (mine.status !== 'clean' || !(await stored(a.tenantId, a.unscannedFileId))) {
        throw new Error(`files.scan did not scan A's upload: ${JSON.stringify(mine)}`);
      }
      for (const id of [b.unscannedFileId, b.attachmentFileId]) {
        if (!(await stored(b.tenantId, id))) throw new Error("files.scan of A removed B's bytes");
      }
      return [];
    },
  },
  'files.sweep': {
    events: ({ a, b, c }) => [
      { topic: 'job.files.sweep', payload: { tenantId: a.tenantId } },
      { topic: 'job.files.sweep', payload: { tenantId: b.tenantId, fileId: b.staleFileId } },
      { topic: 'job.files.sweep', payload: { tenantId: c.tenantId } },
    ],
    produced: async ({ a, b }) => {
      // Control: A's stale file was swept: `deleted_at` set and its bytes removed.
      const mine = await fileRow(a, a.staleFileId);
      if (!mine.deleted || (await stored(a.tenantId, a.staleFileId))) {
        throw new Error(`files.sweep did not sweep A's stale file: ${JSON.stringify(mine)}`);
      }
      for (const id of [b.staleFileId, b.uploadingFileId, b.attachmentFileId]) {
        if (!(await stored(b.tenantId, id))) throw new Error("files.sweep of A removed B's bytes");
      }
      return [];
    },
  },
};
