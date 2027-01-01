// `reports.export` (step T10BS05; docs/design/part-10.md 2.5, 2.6, 2.25 to 2.27 and 4.3): asks for
// the PDF or spreadsheet of a report page. The file is made later by the job
// `reports.export.<format>` (jobs/reports-export.ts) as the person who asked, through their own
// record store; this procedure only checks the request and writes the output row.
//
// - The page comes only from the caller's resolved configuration (`pagesAsStored` of
//   `context.config`, as the job that makes the file reads it: a block that names a field hidden
//   from the caller still counts as a report block, and its values are blank in the file), so a
//   page of another tenant, a page the caller's roles do not reach and a page whose feature the
//   tenant lacks are absent; a page without a `report.*` block is no report. All are `NOT_FOUND`,
//   as is every page while the tenant lacks `reports.pages` (its report blocks would all be left
//   out of the file).
// - `vars` are values, never conditions: only names the page declares, each of the declared type
//   or null, at most 2,000 bytes as the column counts them. The report blocks' own filters compare
//   them with fields (design 2.23), so no value can add a condition or name a field.
// - Then as `print.render` (its helpers, procedures/print.ts): refused under an honoured preview
//   header (a kept file comes only from the published configuration) and without file storage
//   (or a renderer, for a PDF); one `commitChange` locks the person's requests, claims the
//   `commandId`, counts the person's `queued` and `running` outputs of either source (10 at most)
//   and creates the row with the person's `permissionsVersion`, its audit (identifiers only), its
//   event and the job.
import { Buffer } from 'node:buffer';
import { ID_PATTERN, type PageVariable, type ResolvedPage } from '@erp/config';
import { pagesAsStored } from '@erp/config/server';
import {
  claimCommand,
  commitChange,
  completeCommand,
  type Json,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { jobEvent } from '@erp/jobs';
import { NotFoundError } from '@erp/records';
import { objectStore } from '../adapters/object-store.ts';
import { pdfRendererMode } from '../adapters/pdf.ts';
import { permissionsVersion } from '../context.ts';
import { REPORTS_EXPORT_PDF_JOB, REPORTS_EXPORT_XLSX_JOB } from '../jobs/reports-export.ts';
import { tenantContext } from '../middleware/context.ts';
import { createOutput, isPreviewRequest, type OutputFormat } from '../print/outputs.ts';
import { hasReportBlocks } from '../print/template.ts';
import { REPORT_PAGES_FEATURE } from '../reports/export.ts';
import { impl } from './base.ts';
import {
  catalogLang,
  lockRequester,
  RenderReplay,
  refuse,
  refuseTooMany,
  replayedOutput,
  zoneOf,
} from './print.ts';
import { mapped } from './records.ts';

/** The most bytes the variables of one export may take, as `octet_length(vars::text)` counts them. */
export const REPORT_VARS_MAX_BYTES = 2000;

/**
 * Every refusal `reports.export` can give besides `NOT_FOUND` (a refusal of one variable is
 * written `vars.*`). Each has a text in the catalogs (T10BS07).
 */
export const REPORTS_EXPORT_REFUSALS: readonly { path: string; code: string }[] = [
  { path: 'timeZone', code: 'invalid' },
  { path: 'pageId', code: 'print_preview' },
  { path: 'vars.*', code: 'invalid' },
  { path: 'vars', code: 'too_large' },
  { path: 'pageId', code: 'print_unavailable' },
  { path: 'commandId', code: 'invalid_format' },
  { path: 'commandId', code: 'key_reused' },
  { path: 'pageId', code: 'too_many' },
];

/** The job that makes a file of `format`. */
const JOBS: Record<OutputFormat, string> = {
  pdf: REPORTS_EXPORT_PDF_JOB,
  xlsx: REPORTS_EXPORT_XLSX_JOB,
};

type VarValue = string | number | boolean | null;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `value` is a day of the calendar written `YYYY-MM-DD` (no 2026-02-30). */
function isDate(value: string): boolean {
  const m = DATE.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const at = new Date(Date.UTC(year, month - 1, day));
  return at.getUTCFullYear() === year && at.getUTCMonth() === month - 1 && at.getUTCDate() === day;
}

/**
 * Text PostgreSQL's `jsonb` does not store: a NUL character, or half of a surrogate pair (as
 * `unstorable` of workflows/hooks.ts). Such a value is no text: refused, never a failed statement.
 */
function unstorable(text: string): boolean {
  return text.includes('\u0000') || /\p{Cs}/u.test(text);
}

/** Whether `value` is a value of a page variable of `type` (null always is). */
function fits(type: PageVariable['type'], value: VarValue): boolean {
  if (value === null) return true;
  switch (type) {
    case 'text':
      return typeof value === 'string' && !unstorable(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'date':
      return typeof value === 'string' && isDate(value);
    case 'id':
      return typeof value === 'string' && ID_PATTERN.test(value);
    default:
      return false;
  }
}

/**
 * The variables of an export of `page`: every name declared by the page, each value of the
 * declared type or null; else `VALIDATION` `{ path: 'vars.<name>', code: 'invalid' }` for each
 * name that is not. Answers a fresh object of the values (stored as they are).
 */
function checkVars(page: ResolvedPage, vars: Record<string, VarValue>): { [key: string]: Json } {
  const declared = new Map(page.vars.map((v) => [v.name, v.type]));
  const out: { [key: string]: Json } = {};
  const issues: { path: string; code: string }[] = [];
  for (const [name, value] of Object.entries(vars)) {
    const type = declared.get(name);
    if (type === undefined || !fits(type, value)) {
      issues.push({ path: `vars.${name}`, code: 'invalid' });
      continue;
    }
    out[name] = value;
  }
  if (issues.length > 0) throw new ValidationError(issues);
  // `JSON.stringify` is never longer than the stored jsonb's text: a first, cheap check.
  if (Buffer.byteLength(JSON.stringify(out), 'utf8') > REPORT_VARS_MAX_BYTES) {
    throw refuse('vars', 'too_large');
  }
  return out;
}

/**
 * The size check of `vars` as the column `print_outputs_vars_size` counts it:
 * `octet_length(vars::text)` of the stored jsonb, whose text has a space after each `:` and `,`
 * (as `checkStoredSubject` of notifications/notify.ts measures a subject).
 */
async function checkStoredVars(tx: TenantWriteTx, vars: { [key: string]: Json }): Promise<void> {
  const [row] = await tx.query<{ bytes: number }>('select octet_length($1::jsonb::text) as bytes', [
    JSON.stringify(vars),
  ]);
  if (Number(row?.bytes) > REPORT_VARS_MAX_BYTES) throw refuse('vars', 'too_large');
}

export const reports = {
  export: impl.reports.export.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      const { db, actor, user } = ctx;
      // Without report pages every report block would be left out of the file: no report at all.
      if (!ctx.features.includes(REPORT_PAGES_FEATURE)) throw new NotFoundError('unknown report');
      const lang = catalogLang(input.lang);
      const timeZone = zoneOf(input.timeZone);
      // A made file is a stored copy: it comes only from the published configuration.
      if (isPreviewRequest(ctx)) throw refuse('pageId', 'print_preview');
      const page = pagesAsStored(ctx.config).find((p) => p.id === input.pageId);
      if (!page || !hasReportBlocks(page)) throw new NotFoundError('unknown report');
      const vars = checkVars(page, input.vars);
      const format = input.format;
      if (objectStore() === null || (format === 'pdf' && pdfRendererMode() === null)) {
        throw refuse('pageId', 'print_unavailable');
      }
      const permVersion = permissionsVersion(
        ctx.config.heldRoleIds,
        ctx.configVersion,
        ctx.attributesHash,
      );
      const pageId = page.id;
      const outputId = newId();
      const ids = { outputId, pageId, format };
      const commandId = input.commandId;
      try {
        await commitChange(db, {
          actor,
          action: 'report.export_requested',
          object: { kind: 'print_output', id: outputId },
          authorize: async () => {},
          validate: async (tx) => {
            // The lock and the count of `print.render`: a print and an export of the same person
            // wait for each other, and their outputs count together.
            await lockRequester(tx, user.id);
            if (commandId !== undefined) {
              const claim = await claimCommand(tx, {
                commandId,
                actor,
                action: 'report.export_requested',
                object: { kind: 'report_request', id: `${pageId}:${format}` },
              });
              if (claim.replay) throw new RenderReplay(replayedOutput(claim.result));
            }
            await refuseTooMany(tx, user.id);
            await checkStoredVars(tx, vars);
          },
          apply: async (tx) => {
            await createOutput(tx, {
              id: outputId,
              userId: user.id,
              source: 'report',
              format,
              pageId,
              typeId: null,
              recordId: null,
              lang,
              timeZone,
              vars,
              permVersion,
            });
            if (commandId !== undefined) {
              // The identifiers of what the command wrote: the output, under the page it exports
              // (`completeCommand` keeps a `typeId`; a report output has no record type).
              await completeCommand(tx, commandId, { typeId: pageId, id: outputId, version: 1 });
            }
            return ids;
          },
          audit: () => ids,
          events: () => [
            { topic: 'report.export_requested', payload: ids },
            jobEvent(JOBS[format], { outputId }),
          ],
        });
      } catch (error) {
        if (error instanceof RenderReplay) return { outputId: error.outputId };
        throw error;
      }
      return { outputId };
    }),
  ),
};
