// `intake.documents.*`: documents and pasted text as sources of an import project
// (docs/design/part-40-documents.md section 4; autobuild/SPEC.md Q40.471). A document is uploaded with
// `intake.files.start`, whose list of extensions grows with this feature. Every procedure here needs
// both `intake.documents` and `intake.core`: with either off it is `NOT_FOUND`, as an unknown path.
import { z } from 'zod';
import { procedure } from '../../meta.ts';

/** Every procedure of the group; the server asks for `intake.core` as well. */
const member = { feature: 'intake.documents', scope: 'tenant' } as const;

/** The most characters of one pasted text, as `String.length` counts them. */
export const INTAKE_TEXT_MAX = 1_000_000;
export const INTAKE_TEXT_NAME_MAX = 80;

export const documents = {
  /**
   * Puts a pasted text into the project, as a file like any other, in state `uploaded`; it is read
   * by `intake.collect.start`. `VALIDATION`: `text_length` (`content`: 1 to 1,000,000 characters),
   * `file_size` (more bytes than the limit `intake.file_bytes`), `too_many` (20 files a project).
   * `name` is cleaned as the name of a file and gets the ending of `format`; without one, or when
   * nothing is left of it, the file is called "Pasted text". A request of more than 2 MB is refused
   * before all this: a long text in a script of three bytes a character is uploaded as a file.
   * `QUOTA_EXCEEDED` when it does not fit in the storage of the workspace. `CONFLICT`:
   * `project_closed`, `project_removing`, `files_not_configured`.
   */
  addText: procedure({ ...member, effect: 'change', quota: 'storage.bytes' })
    .input(
      z.object({
        projectId: z.string(),
        format: z.enum(['text', 'html']),
        content: z.string(),
        name: z.string().max(INTAKE_TEXT_NAME_MAX).optional(),
      }),
    )
    .output(z.object({ sourceId: z.string() })),
};
