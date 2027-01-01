// `print`: print templates and the files made from them (docs/design/part-10.md 2.6, 2.13, 2.19,
// 2.20 and 4.2 "Procedures"). A print template is a page whose root block is `print.document`;
// it is looked up only in the caller's resolved configuration, so a page the caller's roles do
// not reach, a page that is no template and a record the caller may not read are `NOT_FOUND`.
// The preview is built in the request; a PDF is made by a job as the person who asked and kept
// for that person alone, seven days, under the copy rule of permissions.md §5.2: it is given only
// while their permissions are those it was made under and the record is still theirs to read.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { recordRowSchema } from '../schemas/records.ts';

const templates = { feature: 'print.templates', scope: 'tenant' } as const;
const emails = { feature: 'print.emails', scope: 'tenant' } as const;
const outputs = { feature: 'core', scope: 'tenant' } as const;
const attachments = { feature: 'files.attachments', scope: 'tenant' } as const;

/** The most outputs one `print.outputList` page holds, and the default. */
export const PRINT_OUTPUT_LIST_MAX = 50;
export const PRINT_OUTPUT_LIST_DEFAULT = 20;

/** `queued` and `running` while the job works; `done` with a file; `failed`; `expired` after seven days. */
export const printOutputStateSchema = z.enum(['queued', 'running', 'done', 'failed', 'expired']);
export type PrintOutputState = z.infer<typeof printOutputStateSchema>;

/** A catalog key and how often it applied; never record data, never a word about hidden fields. */
export const printNoticeSchema = z.object({ key: z.string(), count: z.number().int() });

/** One file a person asked for, as that person sees it. */
export const printOutputSchema = z.object({
  id: z.string(),
  /** `print` for a print template, `report` for a report export. */
  source: z.enum(['print', 'report']),
  format: z.enum(['pdf', 'xlsx']),
  state: printOutputStateSchema,
  /** The page title in the language the file was asked in, read now (the row holds no record data). */
  title: z.string(),
  /** ISO times (UTC). */
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  /** When the file is removed, unless it was attached to a record. */
  expiresAt: z.string(),
  /** Bytes, once `done`. */
  size: z.number().int().nullable(),
  /** The code of a failure (`print_member_missing`, `renderer_failed`, ...). */
  error: z.string().nullable(),
  notices: z.array(printNoticeSchema),
  /** Whether the file was attached to a record (it then follows that record). */
  attached: z.boolean(),
});
export type PrintOutput = z.infer<typeof printOutputSchema>;

/** The paper of a built document: portrait dimensions, margins, and whether to turn the page. */
export const printPaperSchema = z.object({
  widthMm: z.number(),
  heightMm: z.number(),
  marginsMm: z.object({
    top: z.number(),
    end: z.number(),
    bottom: z.number(),
    start: z.number(),
  }),
  landscape: z.boolean(),
});

/** What a document is built from: a template of the caller's configuration and one record. */
const docInput = {
  pageId: z.string().max(100),
  recordId: z.string().max(100),
  /** A catalog language (`en`, `ar-XB`); any other value prints in English. */
  lang: z.string().max(100).optional(),
  /** An IANA time zone; default `UTC`. Anything else is `VALIDATION` `{ path: 'timeZone', code: 'invalid' }`. */
  timeZone: z.string().max(100).optional(),
};

export const print = {
  /** The print templates of the caller's configuration for records of `typeId`, by title. */
  templates: procedure({ ...templates, effect: 'read' })
    .input(z.object({ typeId: z.string().max(100) }))
    .output(z.object({ templates: z.array(z.object({ pageId: z.string(), title: z.string() })) })),
  /**
   * The document of a template for one record, built in the request as the caller may see it
   * (with the builder's preview header, as the preview rules say). `strictProblems` lists the
   * fields hidden from the caller that a template marked `legal` uses, for a caller whose own
   * published grants hold `config.edit.pages`; for anyone else, and for any other template, it is
   * empty: that a hidden field exists is not said.
   */
  preview: procedure({ ...templates, effect: 'read' })
    .input(z.object(docInput))
    .output(
      z.object({
        html: z.string(),
        headerHtml: z.string().nullable(),
        footerHtml: z.string().nullable(),
        paper: printPaperSchema,
        dir: z.enum(['ltr', 'rtl']),
        title: z.string(),
        notices: z.array(printNoticeSchema),
        strictProblems: z.array(z.string()),
      }),
    ),
  /**
   * Asks for the PDF of a template for one record; a job makes it as the caller. Refused with
   * `VALIDATION` `{ path: 'pageId', code }`: `print_preview` under the builder's preview header
   * (a kept file comes only from the published configuration), `print_unavailable` without a
   * renderer or file storage, `too_many` while 10 of the caller's files are queued or running.
   * A repeated `commandId` answers the first `outputId`.
   */
  render: procedure({ ...templates, effect: 'change' })
    .input(z.object({ ...docInput, commandId: z.string().max(100).optional() }))
    .output(z.object({ outputId: z.string() })),
  /**
   * The subject, HTML and plain text of an e-mail template (a page whose root is
   * `email.document`) as the caller may see them, built in the request with the builder's
   * preview header as the preview rules say. Without `recordId` the `{= }` segments and the
   * blocks that need a record are empty; a field the caller may not see is blank in all three.
   * A page the caller's configuration does not hold, a page that is no e-mail template and a
   * record the caller may not read are `NOT_FOUND`. Nothing is written or sent. `lang` and
   * `timeZone` follow the rules of `preview`; without `lang` it is in the first language of the
   * request's `Accept-Language`, without `timeZone` in UTC.
   */
  emailPreview: procedure({ ...emails, effect: 'read' })
    .input(z.object({ ...docInput, recordId: docInput.recordId.optional() }))
    .output(z.object({ subject: z.string(), html: z.string(), text: z.string() })),
  /** One of the caller's own files; another person's or an unknown id is `NOT_FOUND`. */
  outputGet: procedure({ ...outputs, effect: 'read' })
    .input(z.object({ outputId: z.string().max(100) }))
    .output(printOutputSchema),
  /** The caller's own files, newest first, with an opaque cursor. */
  outputList: procedure({ ...outputs, effect: 'read' })
    .input(
      z
        .object({
          cursor: z.string().max(500).optional(),
          limit: z.number().int().min(1).max(PRINT_OUTPUT_LIST_MAX).optional(),
        })
        .optional(),
    )
    .output(z.object({ items: z.array(printOutputSchema), nextCursor: z.string().nullable() })),
  /**
   * A 60-second download link of one of the caller's own files. `VALIDATION`
   * `{ path: 'outputId', code }`: `print_not_ready` until it is `done` and after it expired;
   * `print_stale` when the caller's permissions changed since it was made (roles, a publish, and
   * where a role reads them their units, the units below, groups, colleagues or first unit) or
   * the record is no longer theirs to read: the file is made again; `print_preview` under the
   * builder's preview header when the server honours it (the rule is judged on the caller's own
   * published access, never a preview's).
   */
  outputDownload: procedure({ ...outputs, effect: 'read' })
    .input(z.object({ outputId: z.string().max(100) }))
    .output(z.object({ url: z.string(), expiresAt: z.string() })),
  /**
   * Attaches one of the caller's own files to an `attachment` field of a record: the file becomes
   * an ordinary attachment that follows the record's rules, and the output is kept (`attached`).
   * The record is saved through the caller's store as `records.update` saves it (`FORBIDDEN` for
   * a record they may not update, `CONFLICT` for a stale `expectedVersion`), and a file of a record
   * the caller may no longer export is `FORBIDDEN`; the answer is the
   * record as the caller sees it after the save. Another person's output or a record the caller
   * may not read is `NOT_FOUND`. `VALIDATION`: `{ path: 'outputId', code }` `print_not_ready`
   * (not done, expired or already attached), `print_stale` or `print_preview` (as
   * `outputDownload`);
   * `{ path: 'fieldId', code }` `unknown_field` (no field of the type, or hidden from the
   * caller), `not_attachment` (not an `attachment` field) or `read_only` (read-only for them).
   * On any refusal the file stays an output of the caller.
   */
  outputAttach: procedure({ ...attachments, effect: 'change' })
    .input(
      z.object({
        outputId: z.string().max(100),
        typeId: z.string().max(100),
        recordId: z.string().max(100),
        fieldId: z.string().max(100),
        expectedVersion: z.number().int(),
      }),
    )
    .output(z.object({ row: recordRowSchema })),
};
