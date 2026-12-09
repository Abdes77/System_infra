// `files.uploadStart`, `files.uploadComplete` and `files.pending` (step T03S15;
// docs/design/part-03.md D12 to D14, section 4.4). Bytes enter a tenant only this way:
// - start: the name, size and type are checked, one `commitChange` writes the row (status
//   `uploading`, uploaded by the caller), and the object store signs a 10-minute link for exactly
//   this file id, size, type and hash. The key is built by the store from tenant and file id.
// - complete: only the uploader, only while `uploading`; everything else is `NOT_FOUND`, so no
//   id of another user or tenant can be told apart from an unknown one. Size and first bytes are
//   read from the store outside any transaction; bytes that are not what was announced make the
//   file `failed` and are removed. Otherwise one `commitChange` sets the detected type, the hash
//   and status `scanning`, and queues the job `files.scan` in that transaction.
// - pending: the caller's own files that no record holds, of the ids given.
// - info and download (T03S17, design D14, permissions.md §5.3): a file a record holds is reached
//   only through that record. The record is read with the caller's own store (`store.get`), so an
//   unreadable record is no record and a hidden field has no value; only an id found in the value
//   of an `attachment` field the caller sees is looked up, and only on a row claimed for exactly that
//   type, record and field. A link is signed only for a `clean` file, for 60 seconds.
// Every row is read and written through the tenant's database, which is bound to the tenant.
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import { type FieldDef, NotFoundError, type RecordTypeDef, type TypePolicy } from '@erp/records';
import { type ObjectStore, objectStore } from '../adapters/object-store.ts';
import {
  attachmentType,
  cleanFileName,
  DETECT_BYTES,
  detectType,
  type FileStatus,
  MAX_ATTACHMENT_BYTES,
  nameFitsType,
} from '../files/detect.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

/** How long an upload link works: 10 minutes. */
export const UPLOAD_LINK_SECONDS = 10 * 60;
/** The most unfinished uploads (status `uploading`) one user may have. */
export const MAX_UPLOADING_PER_USER = 50;
/** How long a download link works: 60 seconds. */
export const DOWNLOAD_LINK_SECONDS = 60;
/** The job that scans a completed upload (T03S16 defines it). */
export const FILES_SCAN_JOB = 'files.scan';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The refusal of a missing object store (production without a bucket). */
function storeOrConflict(errors: Record<string, unknown>): ObjectStore {
  const store = objectStore();
  if (store) return store;
  const raise = errors as unknown as Record<string, (options?: { data?: unknown }) => Error>;
  throw raise.CONFLICT?.({ data: { reason: 'files_not_configured' } });
}

/** A `CONFLICT` with `reason`. */
function conflict(errors: Record<string, unknown>, reason: string): Error {
  const raise = errors as unknown as Record<string, (options?: { data?: unknown }) => Error>;
  return raise.CONFLICT?.({ data: { reason } }) ?? new Error(reason);
}

type InfoRow = {
  id: string;
  name: string;
  size: string | number;
  content_type: string;
  status: FileStatus;
  created_at: Date | string;
  deleted_at: Date | string | null;
};

const infoOf = (r: InfoRow) => ({
  id: r.id,
  name: r.name,
  size: Number(r.size),
  contentType: r.content_type,
  status: r.status,
  createdAt: new Date(r.created_at).toISOString(),
});

/**
 * The file ids of field `fieldId` of a record as the caller sees it (permissions.md §5.3): the
 * record read through the caller's store, the field an `attachment` field of the type that is not
 * hidden from the caller. `NotFoundError` when there is no such record or field.
 */
async function visibleFileIds(
  context: Parameters<typeof tenantContext>[0],
  typeId: string,
  recordId: string,
  fieldId: string,
): Promise<{ type: RecordTypeDef; recordId: string; field: FieldDef; ids: string[] }> {
  const { store, schema, policy } = tenantContext(context);
  // An unknown type is `NotFoundError`; an unreadable or deleted record is null.
  const row = await store.get(typeId, recordId);
  if (!row) throw new NotFoundError('record not found');
  const type = schema.types.find((t) => t.id === row.typeId);
  const field = type?.fields.find((f) => f.id === fieldId && f.type === 'attachment');
  const rule: TypePolicy | undefined = type ? (policy.types[type.id] ?? policy.all) : undefined;
  if (!type || !field || (rule?.hidden ?? []).includes(field.id)) {
    throw new NotFoundError('unknown field');
  }
  const value = row.values[field.id];
  const ids = Array.isArray(value)
    ? value.filter((x): x is string => typeof x === 'string' && UUID.test(x))
    : [];
  return { type, recordId: row.id, field, ids };
}

/** The rows of `ids` claimed by field `field` of record `recordId` of `type`, in the order of `ids`. */
async function heldFiles(
  db: TenantDb,
  type: RecordTypeDef,
  recordId: string,
  field: FieldDef,
  ids: readonly string[],
): Promise<InfoRow[]> {
  if (ids.length === 0) return [];
  const rows = await db.read((tx) =>
    tx.query<InfoRow>(
      `select id::text as id, name, size, content_type, status, created_at, deleted_at
         from tenant.file_objects
        where tenant_id = $1::uuid and id = any($2::uuid[]) and kind = 'attachment'
          and type_id = $3::uuid and record_id = $4::uuid and field_id = $5::uuid`,
      [tx.tenantId, ids, type.id, recordId, field.id],
    ),
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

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

/** Sets an unfinished upload of `userId` to `failed`; false when it is no longer unfinished. */
function markFailed(
  db: TenantDb,
  actor: Actor,
  userId: string,
  fileId: string,
  reason: string,
): Promise<boolean> {
  return commitChange(db, {
    actor,
    action: 'file.upload.fail',
    object: { kind: 'file', id: fileId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query(
        `update tenant.file_objects set status = 'failed'
          where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment'
            and uploaded_by = $3::uuid and status = 'uploading'
          returning id`,
        [tx.tenantId, fileId, userId],
      );
      return rows.length > 0;
    },
    audit: () => ({ fileId, reason }),
    events: () => [{ topic: 'files.upload.failed', payload: { fileId } }],
  });
}

export const files = {
  uploadStart: impl.files.uploadStart.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { db, actor, user } = tenantContext(context);
      const type = attachmentType(input.contentType);
      const name = cleanFileName(input.name);
      if (!type || !name || !nameFitsType(name, type.contentType)) {
        throw refuse('contentType', 'file_type');
      }
      if (input.size < 1 || input.size > MAX_ATTACHMENT_BYTES) throw refuse('size', 'file_size');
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
            [tx.tenantId, fileId, name, type.contentType, input.size, sha256, user.id],
          );
          return null;
        },
        audit: () => ({ fileId, name, size: input.size, contentType: type.contentType }),
        events: () => [{ topic: 'files.upload.started', payload: { fileId } }],
      });
      const upload = await store.signUpload({
        tenantId: db.tenantId,
        fileId,
        contentType: type.contentType,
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
      const ref = { tenantId: db.tenantId, fileId };
      // Outside any transaction: what the store holds.
      const stat = await store.stat(ref);
      const size = Number(row.size);
      let detected: string | null = null;
      let reason = 'missing';
      if (stat) {
        reason = 'size';
        if (stat.size === size) {
          reason = 'hash';
          if (!stat.sha256 || !row.sha256 || stat.sha256 === row.sha256) {
            reason = 'content';
            const first = await store.readRange({ ...ref, from: 0, to: DETECT_BYTES });
            detected = first
              ? await detectType(first, row.content_type, { whole: size <= DETECT_BYTES })
              : null;
          }
        }
      }
      if (!detected) {
        // Only the call that made the file `failed` removes its bytes.
        if (!(await markFailed(db, actor, user.id, fileId, reason))) {
          throw new NotFoundError('unknown file');
        }
        await store.remove(ref);
        throw refuse('fileId', 'file_content');
      }
      const sha256 = stat?.sha256 ?? row.sha256;
      const contentType = detected;
      await commitChange(db, {
        actor,
        action: 'file.upload.complete',
        object: { kind: 'file', id: fileId },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const rows = await tx.query(
            `update tenant.file_objects
                set content_type = $4, sha256 = $5, status = 'scanning'
              where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment'
                and uploaded_by = $3::uuid and status = 'uploading'
              returning id`,
            [tx.tenantId, fileId, user.id, contentType, sha256],
          );
          // Completed by another call meanwhile: nothing is written.
          if (rows.length === 0) throw new NotFoundError('unknown file');
          return true;
        },
        audit: () => ({ fileId, contentType, size }),
        events: () => [
          { topic: 'files.upload.completed', payload: { fileId } },
          jobEvent(FILES_SCAN_JOB, { fileId }),
        ],
      });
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
    mapped(errors, async () => {
      const { db } = tenantContext(context);
      const seen = await visibleFileIds(context, input.typeId, input.recordId, input.fieldId);
      const rows = await heldFiles(db, seen.type, seen.recordId, seen.field, seen.ids);
      return { files: rows.map(infoOf) };
    }),
  ),

  download: impl.files.download.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const { db } = tenantContext(context);
      const seen = await visibleFileIds(context, input.typeId, input.recordId, input.fieldId);
      const fileId = input.fileId.toLowerCase();
      if (!seen.ids.includes(fileId)) throw new NotFoundError('unknown file');
      const [row] = await heldFiles(db, seen.type, seen.recordId, seen.field, [fileId]);
      if (!row) throw new NotFoundError('unknown file');
      if (row.deleted_at !== null) throw conflict(errors, 'file_blocked');
      if (row.status === 'scanning') throw conflict(errors, 'file_not_ready');
      if (row.status !== 'clean') throw conflict(errors, 'file_blocked');
      const store = storeOrConflict(errors);
      // The adapter shows the file inline only for the five inline types; every other type is a
      // download of `application/octet-stream`.
      return store.signDownload({
        tenantId: db.tenantId,
        fileId: row.id,
        fileName: row.name,
        contentType: row.content_type,
        inline: input.inline === true,
        expiresInS: DOWNLOAD_LINK_SECONDS,
      });
    }),
  ),
};
