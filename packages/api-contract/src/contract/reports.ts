// `reports`: exports of a report page (docs/design/part-10.md 2.5, 2.6, 2.25 to 2.27 and 4.3). A
// report is a page of the caller's resolved configuration that holds at least one `report.*`
// block; its parameters are the page variables. An export is made by a job as the person who
// asked and kept for that person alone in "My files" (the outputs of `print.*`), under the copy
// rule of permissions.md §5.2. A page the caller's configuration does not hold, a page without
// report blocks, and a tenant without `reports.pages` are `NOT_FOUND`.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const exports = { feature: 'reports.export', scope: 'tenant' } as const;

/** The value of one page variable: compared only by the report blocks' own filters. */
export const reportVarValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const reports = {
  /**
   * Asks for the PDF or spreadsheet of a report page with the values of its variables; a job
   * makes it as the caller (`reports.export.pdf`, `reports.export.xlsx`) and the caller is told
   * with the inbox notification `report.ready`. `vars` holds only names the page declares, each
   * a value of the declared type or null (else `VALIDATION` `{ path: 'vars.<name>', code:
   * 'invalid' }`), at most 2,000 bytes (`{ path: 'vars', code: 'too_large' }`). Refused with
   * `{ path: 'pageId', code }`: `print_preview` under the builder's preview header,
   * `print_unavailable` without file storage (or without a renderer for a PDF), `too_many` while
   * 10 of the caller's files (prints and exports) are queued or running. A time zone that is no
   * IANA name is `{ path: 'timeZone', code: 'invalid' }`. A repeated `commandId` answers the
   * first `outputId`.
   */
  export: procedure({ ...exports, effect: 'change' })
    .input(
      z.object({
        pageId: z.string().max(100),
        vars: z.record(z.string().max(100), reportVarValueSchema),
        format: z.enum(['pdf', 'xlsx']),
        /** A catalog language (`en`, `ar-XB`); any other value exports in English. */
        lang: z.string().max(100).optional(),
        /** An IANA time zone; default `UTC`. */
        timeZone: z.string().max(100).optional(),
        commandId: z.string().max(100).optional(),
      }),
    )
    .output(z.object({ outputId: z.string() })),
};
