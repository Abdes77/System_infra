// The one writer of system files (step TINB2S08a; records.md §1.8 and §6.8, attachments): a file
// no member uploaded, such as a customer's picture from WhatsApp or an email attachment, kept as an
// attachment that a system write of the record store can claim. It keeps to the rules of an
// upload (`files.uploadStart` and `files.uploadComplete` of `procedures/files.ts`):
//
// - the bytes decide the type: `detectType` of `files/detect.ts` must name an attachment type for
//   them, tried with the declared type, then the type of the name's extension, then each binary
//   attachment type (a provider that says `application/octet-stream` for a JPEG). A declared type
//   alone never makes a type, and the stored type is the detected one;
// - at most `MAX_ATTACHMENT_BYTES`; the name is cleaned by `cleanFileName` and gets the extension
//   of the detected type when it has none that fits;
// - the bytes go to the object store under the tenant and a `newId()` file id (no key, bucket or
//   path is ever built here); then one `commitChange` writes the `tenant.file_objects` row (`kind`
//   `attachment`, `uploaded_by` null, status `scanning`, its SHA-256) and queues `files.scan` in
//   the same transaction. So the file is never served before the scanner calls it `clean`
//   (`fileForDownload`), and the daily `files.sweep` removes it 24 hours after it was written when
//   no record claimed it, like any attachment.
//
// Nothing else writes a file with `uploaded_by` null that a record may claim: the inbox's media job
// and email poll (TINB2S08b) call this function, and signed widget uploads (TINB2S18) end in the
// same state through the checks of `files.uploadComplete`.
import { createHash } from 'node:crypto';
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import { objectStore } from '../adapters/object-store.ts';
import { FILES_SCAN_JOB } from '../procedures/files.ts';
import {
  ATTACHMENT_TYPES,
  type AttachmentType,
  attachmentType,
  cleanFileName,
  DETECT_BYTES,
  detectType,
  extensionOf,
  MAX_ATTACHMENT_BYTES,
  nameFitsType,
} from './detect.ts';

/** The audit action of a stored system file. */
export const SYSTEM_FILE_ACTION = 'file.system.store';
/** The outbox topic of a stored system file; its payload is `{ fileId }`. */
export const SYSTEM_FILE_STORED = 'files.system.stored';

export interface SystemAttachmentInput {
  /** The whole file. */
  bytes: Uint8Array;
  /** The name the sender gave (cleaned here); may be empty. */
  name: string;
  /** The type the sender named; a hint only, the bytes decide. */
  declaredType?: string | null;
}

export type SystemAttachmentResult =
  | { fileId: string }
  | { refused: 'too_large' | 'type' | 'store_missing' };

/** The attachment types to try for `bytes`, in order, each once. */
function candidates(name: string, declaredType: string | null | undefined): AttachmentType[] {
  const out: AttachmentType[] = [];
  const add = (t: AttachmentType | undefined) => {
    if (t && !out.includes(t)) out.push(t);
  };
  add(declaredType ? attachmentType(declaredType) : undefined);
  const ext = extensionOf(name);
  add(ext ? ATTACHMENT_TYPES.find((t) => t.extensions.includes(ext)) : undefined);
  for (const t of ATTACHMENT_TYPES) if (t.kind === 'binary') add(t);
  return out;
}

/** The type the bytes are, among the candidates; null when they are none of them. */
async function typeOf(
  bytes: Uint8Array,
  name: string,
  declaredType: string | null | undefined,
): Promise<AttachmentType | null> {
  const first = bytes.subarray(0, DETECT_BYTES);
  const whole = bytes.length <= DETECT_BYTES;
  for (const type of candidates(name, declaredType)) {
    const found = await detectType(first, type.contentType, { whole });
    if (found) return attachmentType(found) ?? null;
  }
  return null;
}

/** The name the file is kept under: the cleaned name, with the type's extension when it lacks one. */
function nameFor(name: string, type: AttachmentType): string {
  const clean = cleanFileName(name);
  if (clean && nameFitsType(clean, type.contentType)) return clean;
  return cleanFileName(`${clean || 'file'}.${type.extensions[0] as string}`);
}

/**
 * Stores `bytes` as an unattached attachment of the tenant of `db` that no member uploaded, and
 * queues its scan. Answers its file id, or why nothing was stored: `too_large` (over
 * `MAX_ATTACHMENT_BYTES`), `type` (no bytes, or bytes of no attachment type), `store_missing` (no
 * object store is configured). A refused file writes nothing, neither bytes nor row.
 */
export async function storeSystemAttachment(
  db: TenantDb,
  actor: Actor,
  input: SystemAttachmentInput,
): Promise<SystemAttachmentResult> {
  const { bytes } = input;
  if (bytes.length > MAX_ATTACHMENT_BYTES) return { refused: 'too_large' };
  const type = bytes.length === 0 ? null : await typeOf(bytes, input.name, input.declaredType);
  if (!type) return { refused: 'type' };
  const store = objectStore();
  if (!store) return { refused: 'store_missing' };

  const fileId = newId();
  const name = nameFor(input.name, type);
  const contentType = type.contentType;
  const size = bytes.length;
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const ref = { tenantId: db.tenantId, fileId };
  await store.write({ ...ref, contentType, bytes });
  try {
    await commitChange(db, {
      actor,
      action: SYSTEM_FILE_ACTION,
      object: { kind: 'file', id: fileId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(
          `insert into tenant.file_objects
             (tenant_id, id, kind, name, content_type, size, sha256, status, uploaded_by)
           values ($1::uuid, $2::uuid, 'attachment', $3, $4, $5::bigint, $6, 'scanning', null)`,
          [tx.tenantId, fileId, name, contentType, size, sha256],
        );
        return null;
      },
      audit: () => ({ fileId, name, size, contentType }),
      events: () => [
        { topic: SYSTEM_FILE_STORED, payload: { fileId } },
        jobEvent(FILES_SCAN_JOB, { fileId }),
      ],
    });
  } catch (error) {
    // No row names the bytes, so nothing would ever remove them: they go now.
    await store.remove(ref).catch(() => {});
    throw error;
  }
  return { fileId };
}
