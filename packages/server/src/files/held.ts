// The files a record holds (T03S17, design part 3 D14, permissions.md §5.4), over whatever access
// the caller brings; the API that calls them says who the caller is. A file is reached only
// through its record. The record is read with the caller's own store (`store.get`), so an
// unreadable record is no record and a hidden field has no value; only an id found in the value
// of an `attachment` field the caller sees is looked up, and only on a row claimed for exactly that
// type, record and field. A link is signed only for a `clean` file, for 60 seconds. The gate is
// `attachedFiles` and `fileForDownload` of the record store (T03S21), which the permission
// matrix of part 03 runs too.
import { type AttachmentAccess, attachedFiles, fileForDownload, type HeldFile } from '@erp/records';
import { type ObjectStore, objectStore } from '../adapters/object-store.ts';
import type { FileStatus } from './detect.ts';

/** How long a download link works: 60 seconds. */
export const DOWNLOAD_LINK_SECONDS = 60;
/** The refusal of a missing object store (production without a bucket). */
export function storeOrConflict(errors: Record<string, unknown>): ObjectStore {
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

/** A held file as `files.info` answers it. */
const infoOf = (f: HeldFile) => ({
  id: f.id,
  name: f.name,
  size: f.size,
  contentType: f.contentType,
  status: f.status as FileStatus,
  createdAt: f.createdAt,
  ...(f.uncheckable ? { uncheckable: true } : {}),
});

/** The files of one `attachment` field of one record. */
export async function heldFiles(
  access: AttachmentAccess,
  input: { typeId: string; recordId: string; fieldId: string },
) {
  const files = await attachedFiles(access, input.typeId, input.recordId, input.fieldId);
  return { files: files.map(infoOf) };
}

/** A download link of one held file. */
export async function heldFileDownload(
  access: AttachmentAccess,
  input: {
    typeId: string;
    recordId: string;
    fieldId: string;
    fileId: string;
    inline?: boolean | undefined;
  },
  errors: Record<string, unknown>,
) {
  const check = await fileForDownload(access, input);
  if ('refused' in check) throw conflict(errors, check.refused);
  const store = storeOrConflict(errors);
  // The adapter shows the file inline only for the five inline types; every other type is a
  // download of `application/octet-stream`.
  return store.signDownload({
    tenantId: access.db.tenantId,
    fileId: check.file.id,
    fileName: check.file.name,
    contentType: check.file.contentType,
    inline: input.inline === true,
    expiresInS: DOWNLOAD_LINK_SECONDS,
  });
}
