// The jobs `reports.export.pdf` (queue `pdf`) and `reports.export.xlsx` (queue `bulk`) (design
// part 10, 2.25 to 2.27 and 4.3 "Server"), queued by the procedure `reports.export` in the change
// that creates the output row. Payload `{ outputId }`. The file is made as the person who asked,
// never as the system, in the steps of `print.render` (`print-render.ts`):
//
//   1. the row is read in the job's tenant; a row that is not `queued` or `running`, not a report,
//      or of the other format (done, failed, expired, another tenant's id, no row) ends quietly;
//   2. claim: a change of its own (`commitChange`, not `ctx.commit`, which would record the event
//      done, so a retry after a renderer failure would be skipped) moves the person's row to
//      `running` with `started_at` and a `file_id` chosen once;
//   3. outside any transaction: `exportReport` as the row's `user_id`, then the object written
//      under `file_id` (an overwrite is harmless, so the job can run again);
//   4. record: one `ctx.commit` writes the `file_objects` row (kind `report_export`, status
//      `clean`, uploaded by the person, name `<file id>.pdf` or `.xlsx`), the output `done` with
//      its size, its notices and the `permissionsVersion` it was built under, the audit
//      `report.exported` `{ outputId, format, bytes }`, the event `report.exported` and, in the
//      same change, the notification `report.ready` to the person only.
//
// `renderer_failed`, `renderer_timeout` and any unexpected error (of the export, the store or the
// final commit) throw, so the queue tries again;
// on the last attempt the row is failed with the code first. `report_too_large`,
// `report_feature_off`, a renderer that refuses or is missing, a page or member that is gone and a
// missing object store fail the row at once. A failure tells the person with `report.failed` in
// the change that fails the row. When `reports.export` is off, `@erp/jobs` skips the run and
// `print.outputs.cleanup` fails the row with `print_timeout` after an hour.
import { type Change, commitChange, type Json, type TenantWriteTx } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { objectStore } from '../adapters/object-store.ts';
import { PdfRendererError } from '../adapters/pdf.ts';
import { waitsForDatabase } from '../hosting/waits.ts';
import { notify } from '../notifications/notify.ts';
import { PrintRenderError } from '../print/load.ts';
import {
  claimOutput,
  failOutput,
  finishOutput,
  isUuid,
  type OutputFormat,
  type OutputRow,
  OutputStoreMissingError,
  REPORT_EXPORT_KIND,
  readOutput,
  type StoredOutputFile,
  storeOutputFile,
} from '../print/outputs.ts';
import { type ExportedReport, exportReport, ReportExportError } from '../reports/export.ts';
import { PRINT_TIMEOUT_CODE } from './print-outputs-cleanup.ts';

export const REPORTS_EXPORT_PDF_JOB = 'reports.export.pdf';
export const REPORTS_EXPORT_XLSX_JOB = 'reports.export.xlsx';

/** The payload the procedure `reports.export` queues. */
export interface ReportsExportPayload {
  outputId: string;
}

/** Codes that fail the row at once: running again would give the same answer. */
export const REPORT_FAIL_AT_ONCE: readonly string[] = [
  'report_too_large',
  'report_feature_off',
  'renderer_refused',
  'renderer_missing',
  'print_template_missing',
  'print_member_missing',
  'print_unavailable',
];

/** The code a run without a more precise one fails with on its last attempt. */
export const REPORT_FAILED_CODE = 'print_failed';

/**
 * Every code a report output can fail with: those that fail at once, the renderer's that are
 * tried again, the code of a run without a more precise one, and the cleanup's `print_timeout`
 * (a run that never ended). Each has a text (T10BS07).
 */
export const REPORT_FAILURE_CODES: readonly string[] = [
  ...REPORT_FAIL_AT_ONCE,
  'renderer_failed',
  'renderer_timeout',
  REPORT_FAILED_CODE,
  PRINT_TIMEOUT_CODE,
];

/** Thrown inside a change that found nothing to change, so that it rolls back. */
class NothingToChange extends Error {
  constructor() {
    super('reports.export: the output is no longer this run of the job');
    this.name = 'NothingToChange';
  }
}

/** The code of a failure of the export, or null for an error of no known kind. */
function codeOf(error: unknown): string | null {
  if (error instanceof ReportExportError) return error.code;
  if (error instanceof PdfRendererError) return error.code;
  if (error instanceof PrintRenderError) return error.code;
  if (error instanceof OutputStoreMissingError) return error.code;
  return null;
}

/** The payload's output id when it is a UUID, else ''. */
function outputIdOf(payload: Json | undefined): string {
  const p = (payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}) as {
    [key: string]: Json;
  };
  return isUuid(p.outputId) ? p.outputId.toLowerCase() : '';
}

/** A change of the job on the output `outputId`, as the system actor of the run. */
function outputChange<T>(
  ctx: JobContext,
  outputId: string,
  action: string,
  apply: (tx: TenantWriteTx) => Promise<T | null>,
  audit: (result: T) => Json,
): Change<T> {
  return {
    actor: ctx.actor,
    action,
    object: { kind: 'print_output', id: outputId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const result = await apply(tx);
      if (result === null) throw new NothingToChange();
      return result;
    },
    audit,
    events: () => [{ topic: action, payload: { outputId } }],
  };
}

/** Runs `change`; null when it found nothing to change (and rolled back). */
async function changed<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof NothingToChange) return null;
    throw error;
  }
}

/** Step 2: the person's row claimed in a change of its own; null when it is not to be made. */
function claim(ctx: JobContext, row: OutputRow): Promise<OutputRow | null> {
  return changed(() =>
    commitChange(
      ctx.db,
      outputChange(
        ctx,
        row.id,
        'report.export_started',
        (tx) => claimOutput(tx, { outputId: row.id, userId: row.userId }),
        (r): Json => ({ outputId: r.id, attempt: ctx.attempt }),
      ),
    ),
  );
}

/** The notification of the person of `row`, in the change `tx`. */
const tell = (tx: TenantWriteTx, row: OutputRow, kind: 'report.ready' | 'report.failed') =>
  notify(tx, {
    kind,
    userIds: [row.userId],
    subject: { outputId: row.id },
    dedupeKey: `output:${row.id}`,
  });

/** The person's row failed with `code` and the person told, in the run's `ctx.commit`. */
function fail(ctx: JobContext, row: OutputRow, code: string): Promise<OutputRow | null> {
  return changed(() =>
    ctx.commit(
      outputChange(
        ctx,
        row.id,
        'report.export_failed',
        async (tx) => {
          const failed = await failOutput(tx, { outputId: row.id, userId: row.userId, code });
          if (failed) await tell(tx, failed, 'report.failed');
          return failed;
        },
        (r): Json => ({ outputId: r.id, format: r.format, error: code }),
      ),
    ),
  );
}

/** One run of `reports.export.<format>`. */
export async function reportsExportRun(ctx: JobContext, format: OutputFormat): Promise<JobResult> {
  const outputId = outputIdOf(ctx.event?.payload);
  if (!outputId) return;
  // Step 1: the row of this tenant; anything but a report of this format being made ends quietly.
  const found = await readOutput(ctx.db, outputId);
  if (!found || (found.state !== 'queued' && found.state !== 'running')) return;
  if (found.source !== 'report' || found.format !== format) return;
  const claimed = await claim(ctx, found);
  if (!claimed?.fileId) return;
  const fileId = claimed.fileId;

  // Step 3, outside any transaction; step 4 in the run's commit. A failure of either is tried
  // again; the last attempt fails the row (and tells the person) first.
  try {
    if (!objectStore()) throw new OutputStoreMissingError();
    const exported = await exportReport(ctx.db, { outputId: claimed.id, signal: ctx.signal });
    const file = await storeOutputFile(
      ctx.tenantId,
      fileId,
      exported.bytes,
      exported.contentType,
      `${fileId}.${format}`,
    );
    await finish(ctx, claimed, format, file, exported);
  } catch (error) {
    const code = codeOf(error);
    // The row is gone between the claim and the export: nothing to fail.
    if (code === 'report_output_missing') return;
    if (code !== null && REPORT_FAIL_AT_ONCE.includes(code)) {
      await fail(ctx, claimed, code);
      return;
    }
    if (ctx.lastAttempt && !waitsForDatabase(error))
      await fail(ctx, claimed, code ?? REPORT_FAILED_CODE);
    throw error;
  }
}

/**
 * Step 4: the file row, the output done, the notification to the person, the audit and the
 * event in one commit; nothing when the row is no longer this run's (it rolled back).
 */
function finish(
  ctx: JobContext,
  claimed: OutputRow,
  format: OutputFormat,
  file: StoredOutputFile,
  exported: ExportedReport,
): Promise<OutputRow | null> {
  return changed(() =>
    ctx.commit(
      outputChange(
        ctx,
        claimed.id,
        'report.exported',
        async (tx) => {
          const done = await finishOutput(tx, {
            outputId: claimed.id,
            userId: claimed.userId,
            file,
            permVersion: exported.permVersion,
            kind: REPORT_EXPORT_KIND,
            notices: exported.notices,
          });
          if (done) await tell(tx, done, 'report.ready');
          return done;
        },
        (r): Json => ({ outputId: r.id, format, bytes: file.size }),
      ),
    ),
  );
}

/**
 * Defines `reports.export.pdf` on queue `pdf` and `reports.export.xlsx` on queue `bulk`, both of
 * feature `reports.export`, unless this process knows them already.
 */
export function registerReportsExportJobs(): void {
  if (!jobByName(REPORTS_EXPORT_PDF_JOB)) {
    defineJob({
      name: REPORTS_EXPORT_PDF_JOB,
      queue: 'pdf',
      feature: 'reports.export',
      handler: (ctx) => reportsExportRun(ctx, 'pdf'),
    });
  }
  if (!jobByName(REPORTS_EXPORT_XLSX_JOB)) {
    defineJob({
      name: REPORTS_EXPORT_XLSX_JOB,
      queue: 'bulk',
      feature: 'reports.export',
      handler: (ctx) => reportsExportRun(ctx, 'xlsx'),
    });
  }
}
