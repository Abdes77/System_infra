// `files.uploadStart`, `files.uploadComplete` and `files.pending` (step T03S15;
// docs/design/part-03.md D12 to D14, section 4.4). Bytes enter a tenant only this way:
// - start: the name, size and type are checked, one `commitChange` writes the row (status
//   `uploading`, uploaded by the caller), and the object store signs a 10-minute link for exactly
//   this file id, size, type and hash. The key is built by the store from tenant and file id.
// The checks of start and complete are `files/complete.ts`, which the website chat's uploads
// (TINB2S18) share.
// - complete: only the uploader, only while `uploading`; everything else is `NOT_FOUND`, so no
//   id of another user or tenant can be told apart from an unknown one. Size and first bytes are
//   read from the store outside any transaction; bytes that are not what was announced make the
//   file `failed` and are removed. Otherwise one `commitChange` sets the detected type, the hash
//   and status `scanning`, and queues the job `files.scan` in that transaction.
// - pending: the caller's own files that no record holds, of the ids given.
// - info and download: a file a record holds, `../files/held.ts`.
// Every row is read and written through the tenant's database, which is bound to the tenant.
import { commitChange, type TenantWriteTx, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { type AttachmentAccess, NotFoundError } from '@erp/records';
import { checkUploadStart, completeUpload } from '../files/complete.ts';
import type { FileStatus } from '../files/detect.ts';
import { heldFileDownload, heldFiles, storeOrConflict } from '../files/held.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

/** How long an upload link works: 10 minutes. */
export const UPLOAD_LINK_SECONDS = 10 * 60;
/** The most unfinished uploads (status `uploading`) one user may have. */
export const MAX_UPLOADING_PER_USER = 50;
/** The job that scans a completed upload (T03S16 defines it; `files/complete.ts` queues it). */
export { FILES_SCAN_JOB } from '../files/complete.ts';
export { DOWNLOAD_LINK_SECONDS } from '../files/held.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** What `attachedFiles` and `fileForDownload` read with: the caller's own store and policy. */
const accessOf = (context: Parameters<typeof tenantContext>[0]): AttachmentAccess => {
  const { db, store, schema, policy } = tenantContext(context);
  return { db, store, schema, policy };
};

const refuse = (path: string, code: string): ValidationError =>
  new ValidationError([{ path, code }]);

type UploadRow = {
  id: string;
  name: string;
  size: string | number;
  content_type: string;
  sha256: string | null;
};

/** Locks the uploads of one user in this tenant until the transaction ends. */
async function lockUploader(tx: TenantWriteTx, userId: string): Promise<void> {
  await tx.query('select pg_advisory_xact_lock(hashtextextended($1::text, 0))', [
    `files.upload:${tx.tenantId}:${userId}`,
  ]);
}

export const files = {
  uploadStart: impl.files.uploadStart.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { db, actor, user } = tenantContext(context);
      const checked = checkUploadStart(input, { member: true });
      if ('refused' in checked) throw refuse(checked.refused.path, checked.refused.code);
      const { name, contentType } = checked;
      const store = storeOrConflict(errors);
      const sha256 = input.sha256.toLowerCase();
      const fileId = newId();
      await commitChange(db, {
        actor,
        action: 'file.upload.start',
        object: { kind: 'file', id: fileId },
        authorize: async () => {},
        validate: async (tx) => {
          await lockUploader(tx, user.id);
          const [row] = await tx.query<{ n: number }>(
            `select count(*)::int as n from tenant.file_objects
              where tenant_id = $1::uuid and uploaded_by = $2::uuid and status = 'uploading'`,
            [tx.tenantId, user.id],
          );
          if (Number(row?.n ?? 0) >= MAX_UPLOADING_PER_USER) throw refuse('', 'too_many');
        },
        apply: async (tx) => {
          // The announced hash is kept to be compared with what the store holds on completion.
          await tx.query(
            `insert into tenant.file_objects
               (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
             values ($1::uuid, $2::uuid, 'attachment', $3, $4, $5::bigint, $6, 'uploading',
                     $7::uuid)`,
            [tx.tenantId, fileId, name, contentType, input.size, sha256, user.id],
          );
          return null;
        },
        audit: () => ({ fileId, name, size: input.size, contentType }),
        events: () => [{ topic: 'files.upload.started', payload: { fileId } }],
      });
      const upload = await store.signUpload({
        tenantId: db.tenantId,
        fileId,
        contentType,
        size: input.size,
        sha256,
        expiresInS: UPLOAD_LINK_SECONDS,
      });
      return {
        fileId,
        upload: { url: upload.url, method: upload.method, headers: upload.headers },
        expiresAt: upload.expiresAt,
      };
    }),
  ),

  uploadComplete: impl.files.uploadComplete.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { db, actor, user } = tenantContext(context);
      if (!UUID.test(input.fileId)) throw new NotFoundError('unknown file');
      const store = storeOrConflict(errors);
      const [row] = await db.read((tx) =>
        tx.query<UploadRow>(
          `select id::text as id, name, size, content_type, sha256 from tenant.file_objects
            where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment'
              and uploaded_by = $3::uuid and status = 'uploading'`,
          [tx.tenantId, input.fileId, user.id],
        ),
      );
      if (!row) throw new NotFoundError('unknown file');
      const fileId = row.id;
      const completed = await completeUpload(db, actor, store, row, { uploadedBy: user.id });
      if (!completed.ok) {
        if (completed.reason === 'gone') throw new NotFoundError('unknown file');
        throw refuse('fileId', 'file_content');
      }
      const status: FileStatus = 'scanning';
      return { fileId, status };
    }),
  ),

  pending: impl.files.pending.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { db, user } = tenantContext(context);
      const ids = [...new Set(input.fileIds.filter((id) => UUID.test(id)))];
      if (ids.length === 0) return { files: [] };
      const rows = await db.read((tx) =>
        tx.query<{
          id: string;
          name: string;
          size: string | number;
          content_type: string;
          status: FileStatus;
          created_at: Date | string;
        }>(
          `select id::text as id, name, size, content_type, status, created_at
             from tenant.file_objects
            where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
              and uploaded_by = $3::uuid and record_id is null and attached_at is null
              and deleted_at is null
            order by created_at, id`,
          [tx.tenantId, ids, user.id],
        ),
      );
      return {
        files: rows.map((r) => ({
          id: r.id,
          name: r.name,
          size: Number(r.size),
          contentType: r.content_type,
          status: r.status,
          createdAt: new Date(r.created_at).toISOString(),
        })),
      };
    }),
  ),

  info: impl.files.info.handler(({ input, context, errors }) =>
    mapped(errors, () => heldFiles(accessOf(context), input)),
  ),

  download: impl.files.download.handler(({ input, context, errors }) =>
    mapped(errors, () => heldFileDownload(accessOf(context), input, errors)),
  ),
};
