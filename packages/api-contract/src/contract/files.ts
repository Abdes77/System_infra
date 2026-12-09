// `files`: attachments uploaded straight to object storage (docs/design/part-03.md D12 to D14,
// section 4.4). An upload is started (a row in status `uploading` and a short-lived link signed
// for exactly this file, size, type and hash), the bytes go to the store, and the upload is
// completed: the server checks size and first bytes before the file is scanned.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const attachments = { feature: 'files.attachments', scope: 'tenant' } as const;

/** The most ids one `files.pending` call takes. */
export const MAX_PENDING_IDS = 20;

/** `uploading` until completed, `scanning` until the scan answered, then `clean` or `infected`; `failed` when the bytes were not what was announced. */
export const fileStatusSchema = z.enum(['uploading', 'scanning', 'clean', 'infected', 'failed']);
export type FileStatus = z.infer<typeof fileStatusSchema>;

/** One file as its uploader, or a reader of the record holding it, sees it. */
export const fileInfoSchema = z.object({
  id: z.string(),
  /** The cleaned name, at most 255 characters. */
  name: z.string(),
  /** Bytes. */
  size: z.number().int(),
  /** The type found in the bytes (before completion: the type announced). */
  contentType: z.string(),
  status: fileStatusSchema,
  /** ISO time (UTC). */
  createdAt: z.string(),
});
export type FileInfo = z.infer<typeof fileInfoSchema>;

export const files = {
  /**
   * Starts an upload. The extension of `name` and `contentType` must be one attachment type
   * (PDF, PNG, JPEG, GIF, WebP, plain text, CSV, DOCX, XLSX, PPTX, ODT, ODS, ZIP), otherwise
   * `VALIDATION` `file_type`; `size` 1 to 25 MB, otherwise `VALIDATION` `file_size`; at most 50 uploads of the user unfinished, otherwise
   * `VALIDATION` `too_many`. `sha256` is the hex SHA-256 of the bytes. The answer's link lasts 10
   * minutes and takes exactly these bytes: send `upload.method` to `upload.url` with
   * `upload.headers`. No object storage configured: `CONFLICT` `reason: 'files_not_configured'`.
   */
  uploadStart: procedure(attachments)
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
  uploadComplete: procedure(attachments)
    .input(z.object({ fileId: z.string() }))
    .output(z.object({ fileId: z.string(), status: fileStatusSchema })),
  /** Of the given ids (at most 20), the files the caller uploaded that no record holds yet. */
  pending: procedure(attachments)
    .input(z.object({ fileIds: z.array(z.string()).max(MAX_PENDING_IDS) }))
    .output(z.object({ files: z.array(fileInfoSchema) })),
};
