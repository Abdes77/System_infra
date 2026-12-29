// The Zod forms of a file a record holds: what `files.info` and `files.download` take and answer,
// for the tenant contract and the portal contract alike (docs/design/part-03.md D14).
import { z } from 'zod';

/** `uploading` until completed, `scanning` until the scan answered, then `clean` or `infected`; `failed` when the bytes were not what was announced or nobody could judge them. */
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
  /**
   * Only on a `failed` file a record holds: the file is kept, but it could not be checked for malware
   * (it is password-protected, for example), so nobody can download it.
   */
  uncheckable: z.boolean().optional(),
});
export type FileInfo = z.infer<typeof fileInfoSchema>;

/** One `attachment` field of one record. */
export const recordFilesInputSchema = z.object({
  typeId: z.string(),
  recordId: z.string(),
  fieldId: z.string(),
});
export const recordFilesSchema = z.object({ files: z.array(fileInfoSchema) });
export const fileDownloadInputSchema = recordFilesInputSchema.extend({
  fileId: z.string(),
  inline: z.boolean().optional(),
});
export const fileLinkSchema = z.object({
  url: z.string(),
  /** ISO time the link stops working. */
  expiresAt: z.string(),
});
