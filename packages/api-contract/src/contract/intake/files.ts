// `intake.files.*`: the export files a person puts into a project (docs/design/part-40-core.md
// section 4.3, decisions C15 and C16; autobuild/SPEC.md Q40.104). A source file is no attachment:
// no answer holds the id of its file, and nothing gives its bytes back.
import { z } from 'zod';
import { procedure } from '../../meta.ts';
import { intakeSourceSchema, member } from './projects.ts';

const bySource = z.object({ projectId: z.string(), sourceId: z.string() });

export const files = {
  /**
   * Announces a file and answers the link to send it to. The extension of `name` says what it is:
   * `csv`, `tsv`, `txt`, `xlsx`, `vcf`, `json` or `zip`, and with the feature `intake.documents` also
   * `pdf`, `docx`, `eml`, `html`, `htm`, `jpg`, `jpeg`, `png`, `webp` or `gif`, otherwise `VALIDATION`
   * `file_type`; `size` 1 byte to the limit `intake.file_bytes` (25 MB at most), otherwise `file_size`; at most 20 files a
   * project, otherwise `too_many`. `sha256` is the hex SHA-256 of the bytes. The link lasts 10
   * minutes and takes exactly these bytes: send `upload.method` to `upload.url` with
   * `upload.headers`, then call `complete`. `QUOTA_EXCEEDED` when the file does not fit in the
   * storage of the workspace. `CONFLICT`: `project_closed`, `project_removing`,
   * `files_not_configured` (no object storage).
   */
  start: procedure({ ...member, effect: 'change', quota: 'storage.bytes' })
    .input(
      z.object({
        projectId: z.string(),
        name: z.string().min(1).max(1024),
        size: z.number().int(),
        sha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
      }),
    )
    .output(
      z.object({
        sourceId: z.string(),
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
   * Says that the bytes were sent. Bytes that are missing or not what was announced make the file
   * `failed`, are removed and answer `VALIDATION` `file_content`; otherwise it is `uploaded`. A file
   * that is no longer `uploading` is answered with the state it has. `CONFLICT` for one that is:
   * `project_closed`, `project_removing`, `files_not_configured`.
   */
  complete: procedure({ ...member, effect: 'change' })
    .input(bySource)
    .output(z.object({ state: intakeSourceSchema.shape.state })),
  /**
   * Takes a file out of the project, with its bytes; the tables read from it become `stale`.
   * `CONFLICT`: `run_active` while a run is queued, running or paused, `project_removing`.
   */
  remove: procedure({ ...member, effect: 'change' })
    .input(bySource)
    .output(z.object({})),
};
