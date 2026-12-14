// The only way an image reaches a document (design part 10, 2.17). `print.image` shows the
// tenant's logo or an image held in an attachment field of the printed record; the bytes are
// read here, as the person who prints, after the checks a download makes, and inlined.
//
// - A field image: the record read with the person's store, the file id taken from the field
//   value they see (at `ref.index`), then `fileForDownload` of `@erp/records`, the check of
//   `files.download` (the record read again through the store, the field an attachment field not
//   hidden from them, the id in the value, the row claimed by exactly that field of that record,
//   status `clean`, not deleted), then the object store.
// - The logo: one source for preview and PDF. The caller passes `ref.logoFileId` (a request takes
//   it from `brandingOf(context.tenant)`, a job from its payload); it is re-checked here by
//   `readFile` of `../adapters/files.ts` as a logo file of this tenant (`tenant_id` and row
//   security of `db`), `clean` and not deleted. An attachment id is unknown to `readFile`.
//
// Either way the bytes are accepted only when `detectType` finds PNG, JPEG, WebP or GIF in the
// whole file and it is the type of the file's row, at most 5 MB, and while the document's budget
// (10 MB in all) allows. SVG and anything else are refused. Any refusal or failure is null, never
// an error: the image prints as an empty frame. Nothing here reads as the system.
import { Buffer } from 'node:buffer';
import type { TenantDb } from '@erp/db';
import type { ImageData } from '@erp/print';
import type { PrintImageRef } from '@erp/print/walk';
import { type AttachmentAccess, fileForDownload } from '@erp/records';
import { readFile } from '../adapters/files.ts';
import { objectStore } from '../adapters/object-store.ts';
import { detectType } from '../files/detect.ts';

/** The largest image inlined, in bytes. */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** The most image bytes one document inlines, in all. */
export const DOCUMENT_IMAGE_BYTES = 10 * 1024 * 1024;
/** The image types a document inlines, judged by their bytes. */
export const PRINT_IMAGE_TYPES: readonly ImageData['mime'][] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];

/** What is left of one document's image bytes; `loadImage` takes from it. */
export interface ImageBudget {
  left: number;
}

/** A fresh budget for one document (10 MB). */
export function imageBudget(): ImageBudget {
  return { left: DOCUMENT_IMAGE_BYTES };
}

/** An image of an attachment field of a record, as `print.image` asks for it. */
export type FieldImageRef = Extract<PrintImageRef, { kind: 'field' }>;
/** The tenant's logo, with the id the caller took from the branding (or a job's payload). */
export interface LogoImageRef {
  kind: 'logo';
  logoFileId?: string | null | undefined;
}
export type LoadImageRef = FieldImageRef | LogoImageRef;

/** The person's own access: the store, schema and policy their requests use. */
export type ImageAccess = Pick<AttachmentAccess, 'store' | 'schema' | 'policy'>;

const FILE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Candidate {
  bytes: Uint8Array;
  /** The content type of the file's row. */
  contentType: string;
}

/** The bytes of a field image after the checks of a download; null on any refusal. */
async function fieldImage(
  db: TenantDb,
  access: ImageAccess,
  ref: FieldImageRef,
  budget: ImageBudget,
): Promise<Candidate | null> {
  if (!Number.isInteger(ref.index) || ref.index < 0) return null;
  // The value the person sees: an unreadable record is null, a hidden field has no value.
  const row = await access.store.get(ref.typeId, ref.id);
  if (!row) return null;
  const value = row.values[ref.fieldId];
  if (!Array.isArray(value)) return null;
  const fileId: unknown = value[ref.index];
  if (typeof fileId !== 'string' || !FILE_ID.test(fileId)) return null;
  const check = await fileForDownload(
    { db, store: access.store, schema: access.schema, policy: access.policy },
    { typeId: ref.typeId, recordId: ref.id, fieldId: ref.fieldId, fileId },
  );
  if (!('file' in check)) return null;
  const { file } = check;
  // Judged by the row before any byte is read.
  if (file.size > IMAGE_MAX_BYTES || file.size > budget.left) return null;
  if (!(PRINT_IMAGE_TYPES as readonly string[]).includes(file.contentType)) return null;
  const store = objectStore();
  if (!store) return null;
  const bytes = await store.read({ tenantId: db.tenantId, fileId: file.id });
  return bytes ? { bytes, contentType: file.contentType } : null;
}

/** The bytes of the tenant's logo `logoFileId`; null when it is no clean logo of this tenant. */
async function logoImage(db: TenantDb, ref: LogoImageRef): Promise<Candidate | null> {
  const id = ref.logoFileId;
  if (typeof id !== 'string' || !FILE_ID.test(id)) return null;
  const file = await readFile(db, id.toLowerCase());
  if (file?.kind !== 'logo') return null;
  return { bytes: file.bytes, contentType: file.contentType };
}

/**
 * The image `ref` as the person of `access` may print it, inlined, or null when any check refuses
 * it. `db` is the tenant's database; `budget` is the document's and is reduced by what is taken.
 */
export async function loadImage(
  db: TenantDb,
  access: ImageAccess,
  ref: LoadImageRef,
  budget: ImageBudget,
): Promise<ImageData | null> {
  try {
    const found =
      ref.kind === 'logo' ? await logoImage(db, ref) : await fieldImage(db, access, ref, budget);
    if (!found) return null;
    const { bytes } = found;
    if (bytes.byteLength === 0 || bytes.byteLength > IMAGE_MAX_BYTES) return null;
    if (bytes.byteLength > budget.left) return null;
    const type = await detectType(bytes, found.contentType, { whole: true });
    const mime = PRINT_IMAGE_TYPES.find((t) => t === type);
    if (!mime) return null;
    // Checked again with no wait before taking, so images loaded at once share the budget.
    if (bytes.byteLength > budget.left) return null;
    budget.left -= bytes.byteLength;
    return {
      mime,
      base64: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64'),
    };
  } catch {
    return null;
  }
}
