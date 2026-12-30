// The checks of a signed direct upload (design part 03, D12 to D14 and 4.4), shared by the two
// ways bytes enter a tenant through a signed link: a member's upload (`files.uploadStart` and
// `files.uploadComplete` of `procedures/files.ts`) and a website visitor's (the widget's
// `uploadStart` and send of `inbox/widget/service.ts`, TINB2S18). One rule, one place:
// - start: the name and type must be one attachment type whose extension fits the type, and the
//   size 1 to `MAX_ATTACHMENT_BYTES` (`checkUploadStart`); a member may also start an e-mail or a
//   web page (`MEMBER_TYPES`), a visitor never;
// - complete: what the store holds must have the announced size and SHA-256, and its first bytes
//   must be of an attachment type (`detectType`). Bytes that are not what was announced make the
//   file `failed` and are removed (only by the call that made it `failed`); otherwise one
//   `commitChange` sets the detected type, the hash and status `scanning`, and queues the job
//   `files.scan` in that transaction (`completeUpload`).
// The caller reads its own unfinished row first (a member's by `uploaded_by`, a visitor's by the
// session's `pending_files`); every write here is bound to that uploader and to status `uploading`.
import { type Actor, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { jobEvent } from '@erp/jobs';
import type { ObjectStore } from '../adapters/object-store.ts';
import {
  ATTACHMENT_TYPES,
  cleanFileName,
  DETECT_BYTES,
  detectType,
  extensionOf,
  MAX_ATTACHMENT_BYTES,
  MEMBER_TYPES,
  normalizeContentType,
} from './detect.ts';

/** The job that scans a completed upload (T03S16 defines it). */
export const FILES_SCAN_JOB = 'files.scan';

/** Why a start was refused: the field and the code `files.uploadStart` answers. */
export interface UploadStartRefusal {
  path: 'contentType' | 'size';
  code: 'file_type' | 'file_size';
}

/** The announced facts of an upload, as the uploader sent them. */
export interface UploadStartInput {
  name: string;
  contentType: string;
  size: number;
}

/**
 * The cleaned name and the attachment type of an upload about to start, or why it is refused:
 * `file_type` when the type is no attachment type or the name's extension does not fit it,
 * `file_size` when the size is not 1 to `MAX_ATTACHMENT_BYTES`. `member` says that a signed-in
 * member uploads, who may also send `MEMBER_TYPES`; without it only `ATTACHMENT_TYPES` pass.
 */
export function checkUploadStart(
  input: UploadStartInput,
  options: { member?: boolean } = {},
): { name: string; contentType: string } | { refused: UploadStartRefusal } {
  const claimed = normalizeContentType(input.contentType);
  const name = cleanFileName(input.name);
  const extension = extensionOf(name);
  const allowed = options.member ? [...ATTACHMENT_TYPES, ...MEMBER_TYPES] : ATTACHMENT_TYPES;
  const type = allowed.find(
    ({ contentType, extensions }) => contentType === claimed && extensions.includes(extension),
  );
  if (!type) {
    return { refused: { path: 'contentType', code: 'file_type' } };
  }
  if (!(input.size >= 1 && input.size <= MAX_ATTACHMENT_BYTES)) {
    return { refused: { path: 'size', code: 'file_size' } };
  }
  return { name, contentType: type.contentType };
}

/** An unfinished upload as its row holds it. */
export interface UploadingFile {
  id: string;
  size: string | number;
  content_type: string;
  sha256: string | null;
}

/** Who may complete the upload, and what else its transactions check or do. */
export interface CompleteScope {
  /** The uploader: a member's user id, or null for a system file (a visitor's upload). */
  uploadedBy: string | null;
  /**
   * In the completing transaction, before the row changes: false writes nothing and answers
   * `gone` (the widget's session must still be live and hold the file).
   */
  guard?: (tx: TenantWriteTx) => Promise<boolean>;
  /** In the transaction that makes the file `failed` (the widget lets go of it). */
  onFailed?: (tx: TenantWriteTx) => Promise<void>;
}

/**
 * What a completion came to: `scanning` with the detected type, or refused: `gone` (the row is no
 * longer this uploader's unfinished upload, or the guard said no; nothing was written) or
 * `content` (the bytes were not what was announced: the file is `failed` and its bytes removed).
 */
export type CompleteOutcome =
  | { ok: true; contentType: string; size: number }
  | { ok: false; reason: 'gone' | 'content' };

/** Thrown inside a change to roll it back with nothing written. */
class Gone extends Error {
  constructor() {
    super('files: upload gone');
    this.name = 'Gone';
  }
}

/** Sets the unfinished upload to `failed`; false when it is no longer unfinished. */
function markFailed(
  db: TenantDb,
  actor: Actor,
  scope: CompleteScope,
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
            and uploaded_by is not distinct from $3::uuid and status = 'uploading'
          returning id`,
        [tx.tenantId, fileId, scope.uploadedBy],
      );
      if (rows.length > 0 && scope.onFailed) await scope.onFailed(tx);
      return rows.length > 0;
    },
    audit: () => ({ fileId, reason }),
    events: () => [{ topic: 'files.upload.failed', payload: { fileId } }],
  });
}

/**
 * Completes the unfinished upload `file` of the tenant of `db`: reads what `store` holds (outside
 * any transaction), judges it by its size, hash and first bytes, and either makes it `scanning`
 * with `files.scan` queued in one `commitChange`, or `failed` with its bytes removed.
 */
export async function completeUpload(
  db: TenantDb,
  actor: Actor,
  store: ObjectStore,
  file: UploadingFile,
  scope: CompleteScope,
): Promise<CompleteOutcome> {
  const fileId = file.id;
  const ref = { tenantId: db.tenantId, fileId };
  // Outside any transaction: what the store holds.
  const stat = await store.stat(ref);
  const size = Number(file.size);
  let detected: string | null = null;
  let reason = 'missing';
  if (stat) {
    reason = 'size';
    if (stat.size === size) {
      reason = 'hash';
      if (!stat.sha256 || !file.sha256 || stat.sha256 === file.sha256) {
        reason = 'content';
        const first = await store.readRange({ ...ref, from: 0, to: DETECT_BYTES });
        detected = first
          ? await detectType(first, file.content_type, { whole: size <= DETECT_BYTES })
          : null;
      }
    }
  }
  if (!detected) {
    // Only the call that made the file `failed` removes its bytes.
    if (!(await markFailed(db, actor, scope, fileId, reason))) return { ok: false, reason: 'gone' };
    await store.remove(ref);
    return { ok: false, reason: 'content' };
  }
  const sha256 = stat?.sha256 ?? file.sha256;
  const contentType = detected;
  try {
    await commitChange(db, {
      actor,
      action: 'file.upload.complete',
      object: { kind: 'file', id: fileId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        if (scope.guard && !(await scope.guard(tx))) throw new Gone();
        const rows = await tx.query(
          `update tenant.file_objects
              set content_type = $4, sha256 = $5, status = 'scanning'
            where tenant_id = $1::uuid and id = $2::uuid and kind = 'attachment'
              and uploaded_by is not distinct from $3::uuid and status = 'uploading'
            returning id`,
          [tx.tenantId, fileId, scope.uploadedBy, contentType, sha256],
        );
        // Completed by another call meanwhile: nothing is written.
        if (rows.length === 0) throw new Gone();
        return true;
      },
      audit: () => ({ fileId, contentType, size }),
      events: () => [
        { topic: 'files.upload.completed', payload: { fileId } },
        jobEvent(FILES_SCAN_JOB, { fileId }),
      ],
    });
  } catch (error) {
    if (error instanceof Gone) return { ok: false, reason: 'gone' };
    throw error;
  }
  return { ok: true, contentType, size };
}
