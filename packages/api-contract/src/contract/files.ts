// `files`: attachments uploaded straight to object storage (docs/design/part-03.md D12 to D14,
// section 4.4). An upload is started (a row in status `uploading` and a short-lived link signed
// for exactly this file, size, type and hash), the bytes go to the store, and the upload is
// completed: the server checks size and first bytes before the file is scanned. A saved record
// claims the file for one of its `attachment` fields; from then on its facts and bytes are reached
// only through that record: `files.info` and `files.download` read the record as the caller may
// see it and serve only ids found in the visible field value (permissions.md §5.4).
import { z } from 'zod';
import { procedure } from '../meta.ts';
import {
  fileDownloadInputSchema,
  fileInfoSchema,
  fileLinkSchema,
  fileStatusSchema,
  recordFilesInputSchema,
  recordFilesSchema,
} from '../schemas/files.ts';

const attachments = { feature: 'files.attachments', scope: 'tenant' } as const;

/** The most ids one `files.pending` call takes. */
export const MAX_PENDING_IDS = 20;

export const files = {
  /**
   * Starts an upload. The extension of `name` and `contentType` must be one attachment type
   * (PDF, PNG, JPEG, GIF, WebP, plain text, CSV, DOCX, XLSX, PPTX, ODT, ODS, ZIP, e-mail), otherwise
   * `VALIDATION` `file_type`. An e-mail is an `.eml` sent as `message/rfc822`, its bytes unchanged.
   * A web page (`.html`, `.htm`) is sent as `text/plain`, in UTF-8, under its own name: a browser
   * names it `text/html`, which is refused. `size` 1 to 25 MB, otherwise `VALIDATION` `file_size`;
   * at most 50 uploads of the user unfinished, otherwise `VALIDATION` `too_many`. `sha256` is the
   * hex SHA-256 of the bytes. The answer's link lasts 10 minutes and takes exactly these bytes: send
   * `upload.method` to `upload.url` with `upload.headers`. No object storage configured: `CONFLICT`
   * `reason: 'files_not_configured'`.
   */
  uploadStart: procedure({ ...attachments, effect: 'change', quota: 'storage.bytes' })
    .input(
      z.object({
        name: z.string().min(1).max(1024),
        /** 1 to 25 MB; anything else is `VALIDATION` `file_size`. */
        size: z.number().int(),
        contentType: z.string().min(1).max(255),
        sha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
      }),
    )
    .output(
      z.object({
        fileId: z.string(),
        upload: z.object({
          url: z.string(),
          method: z.literal('PUT'),
          headers: z.record(z.string(), z.string()),
        }),
        /** ISO time the link stops working. */
        expiresAt: z.string(),
      }),
    ),
  /**
   * Completes an upload of the caller that is still `uploading` (anything else is `NOT_FOUND`).
   * The server checks the stored size and first bytes: bytes that are not what was announced
   * make the file `failed`, are removed and answer `VALIDATION` `file_content`. Otherwise the file
   * is `scanning` until the malware scan answers.
   */
  uploadComplete: procedure({ ...attachments, effect: 'change' })
    .input(z.object({ fileId: z.string() }))
    .output(z.object({ fileId: z.string(), status: fileStatusSchema })),
  /** Of the given ids (at most 20), the files the caller uploaded that no record holds yet. */
  pending: procedure({ ...attachments, effect: 'read' })
    .input(z.object({ fileIds: z.array(z.string()).max(MAX_PENDING_IDS) }))
    .output(z.object({ files: z.array(fileInfoSchema) })),
  /**
   * The files of one `attachment` field of a record, in the order of the field value. The record
   * is read as the caller may see it: no such record, a record the caller may not read, or a field
   * that is not an `attachment` field of the type or is hidden from the caller is `NOT_FOUND`.
   */
  info: procedure({ ...attachments, effect: 'read' })
    .input(recordFilesInputSchema)
    .output(recordFilesSchema),
  /**
   * A link to the bytes of one file of an `attachment` field, valid for 60 seconds. The record is
   * read as for `files.info`, and `fileId` must be in the field value the caller sees, otherwise
   * `NOT_FOUND`. A file still being scanned is `CONFLICT` `reason: 'file_not_ready'`; one that
   * could not be checked for malware is `reason: 'file_not_checkable'`; an infected
   * or failed file, or one whose bytes are deleted, is `CONFLICT` `reason: 'file_blocked'`. With
   * `inline`, a PNG, JPEG, GIF, WebP or PDF is shown in the browser; every other file, and every
   * file without `inline`, is a download of type `application/octet-stream`. No object storage
   * configured: `CONFLICT` `reason: 'files_not_configured'`.
   */
  download: procedure({ ...attachments, effect: 'read' })
    .input(fileDownloadInputSchema)
    .output(fileLinkSchema),
};
