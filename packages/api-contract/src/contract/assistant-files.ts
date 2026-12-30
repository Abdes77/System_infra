// `assistantFiles`: files a user hands to the assistant (TAS9; docs/design/part-46.md D13, 4.5).
// The bytes come in through `files.uploadStart` and `files.uploadComplete`; `add` then names such
// an upload to the assistant, which reads it once the malware scan found it clean. Only the
// caller's own upload that no record holds, at most 24 hours old, is reached. Everything else is
// `NOT_FOUND`, one answer for every reason: an unknown id, a colleague's or another tenant's
// file, a file a record holds, an unfinished or removed upload, a support session, a preview, a
// tenant without `files.attachments`. No object storage configured: `CONFLICT`
// `reason: 'files_not_configured'`.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const assistantFile = { feature: 'assistant.files', scope: 'tenant', effect: 'change' } as const;
const input = z.object({ fileId: z.string() });

/** `waiting` until the scan answered and the file was read; then `ready`, or `unreadable` with a code. */
export const assistantFileStateSchema = z.enum(['waiting', 'ready', 'unreadable']);
export type AssistantFileState = z.infer<typeof assistantFileStateSchema>;

export const assistantFileKindSchema = z.enum(['picture', 'text', 'table', 'document', 'other']);
export type AssistantFileKind = z.infer<typeof assistantFileKindSchema>;

const status = {
  state: assistantFileStateSchema,
  kind: assistantFileKindSchema,
  /**
   * Only with `unreadable`: `file_blocked` (infected, or not what was announced),
   * `kind_not_readable`, `damaged`, `too_slow`, `too_large`, `password`, or a code of the kind's reader
   * (`picture_too_large`). A reader added later brings its own. A document (PDF, Word, e-mail, HTML,
   * also a web page kept as text) is `reading_off` while documents are off: no reader of documents is
   * registered, or the workspace has no `intake.documents`. It is `reading_failed` when the reader
   * could not be reached. For a document neither of these two nor `too_slow` is final: the next `add`
   * or `get` can answer `ready`, and what was `ready` is `reading_off` while documents are off.
   */
  code: z.string().optional(),
};

export const assistantFiles = {
  /**
   * Hands an upload to the assistant for 24 hours from its upload. A second `add` answers the
   * present state. At most 20 files of a user at a time, otherwise `VALIDATION` `too_many`.
   */
  add: procedure(assistantFile).input(input).output(z.object(status)),
  /** A file handed over with `add`. A clean file not read yet is read now, so this may write. */
  get: procedure(assistantFile)
    .input(input)
    .output(
      z.object({
        ...status,
        name: z.string(),
        /** Null until the file is read, and for a picture. */
        pages: z.number().int().nullable(),
        /**
         * Codes of what was left out of the text (`text_cut`, `marks_removed`, `line_split`). A
         * spreadsheet (XLSX, ODS) has one page per sheet and also: `sheet_rows:<page>:<rows of the
         * sheet>` or `sheet_rows_min:...` when the count ended early, `sheet_cut:<page>:<rows with a
         * line>`, `sheets_left:<n>`, `sheets_unread:<n>`, `hidden_text` with `hidden_sheets:<n>`,
         * `hidden_rows:<n>`, `hidden_columns:<n>`, `hidden_cells:<n>`, `formula_without_value` and
         * `cell_cut`. A document (PDF, Word, e-mail, HTML) has instead: `hidden_text` (text a person
         * does not see was left out), `hidden_unsure`, `bodies_differ` (the two forms of an e-mail say
         * different things), `page_unread`, `pictures_skipped`, `table_uncertain`, `pages_left` (it has
         * more pages than were read), `attachments_left:<n>` of an e-mail, `scanned_page:<page>` for
         * each of the first 4 pages without text and `scanned_pages_left:<n>` for the others. Numbers
         * only, never a name or a text of the file.
         */
        notices: z.array(z.string()),
      }),
    ),
  /** Takes the file back from the assistant. The upload itself goes with the daily `files.sweep`. */
  remove: procedure(assistantFile)
    .input(input)
    .output(z.object({ removed: z.literal(true) })),
};
