// The job `print.render` (design part 10, 2.13, 2.14, 2.20 and 4.2 "Jobs"), queued by the
// procedure `print.render` in the change that creates the output row. Payload `{ outputId,
// logoFileId? }`: the row, and the logo the request resolved, so the PDF shows the logo of the
// preview (`loadImage` re-checks it as a clean logo of this tenant; another tenant's id finds
// nothing). The PDF is made as the person who asked, never as the system:
//
//   1. the row is read in the job's tenant; a row that is not `queued` or `running` (done,
//      failed, expired, another tenant's id, no row) ends the run quietly;
//   2. claim: a change of its own (`commitChange`, not `ctx.commit`, which would record the event
//      done, so a retry after a renderer failure would be skipped) moves the person's row to
//      `running` with `started_at` and a `file_id` chosen once;
//   3. outside any transaction: `renderDocumentPdf` as the row's `user_id` (T07A's
//      `recipientAccess`, through `printAccess`) with the row's `lang` and `time_zone`, then the
//      object written under `file_id` (an overwrite is harmless, so the job can run again);
//   4. record: one `ctx.commit` writes the `file_objects` row (kind `print_output`, status
//      `clean`, uploaded by the person, name `<file id>.pdf`), the output `done` with its size
//      and the `permissionsVersion` of the access it was built with (the person's roles may have
//      changed since the request: the copy rule compares a download with the version the file
//      was made under, T10AS12), the audit `print.rendered` `{ outputId, bytes }` and the event
//      `print.rendered`.
//
// `PdfRendererError` `renderer_failed` and `renderer_timeout` (and any other unexpected error)
// throw, so the queue tries again; on the last attempt the row is failed with the code first. A
// renderer that refuses the document or is missing, a template, record or member that is gone,
// and a missing object store fail the row at once and end without throwing. Every statement on
// the row names the tenant and, from the claim on, the person of the row.
import { type Change, commitChange, type Json, type TenantWriteTx } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { objectStore } from '../adapters/object-store.ts';
import { PdfRendererError } from '../adapters/pdf.ts';
import { waitsForDatabase } from '../hosting/waits.ts';
import { PrintRenderError, PrintStrictError } from '../print/load.ts';
import {
  claimOutput,
  failOutput,
  finishOutput,
  isUuid,
  type OutputRow,
  OutputStoreMissingError,
  PDF_CONTENT_TYPE,
  readOutput,
  type StoredOutputFile,
  storeOutputFile,
} from '../print/outputs.ts';
import { renderDocumentPdf } from '../print/render.ts';

export const PRINT_RENDER_JOB = 'print.render';

/** The payload the procedure `print.render` queues. */
export interface PrintRenderPayload {
  outputId: string;
  /** The tenant's logo as the request resolved it. */
  logoFileId?: string;
}

/** Codes that fail the row at once: running again would give the same answer. */
export const PRINT_FAIL_AT_ONCE: readonly string[] = [
  'renderer_refused',
  'renderer_missing',
  'print_template_missing',
  'print_record_missing',
  'print_member_missing',
  'print_unavailable',
];

/** The code a run without a more precise one fails with on its last attempt. */
export const PRINT_FAILED_CODE = 'print_failed';

/** Thrown inside a change that found nothing to change, so that it rolls back. */
class NothingToChange extends Error {
  constructor() {
    super('print.render: the output is no longer this run of the job');
    this.name = 'NothingToChange';
  }
}

/** The code of a failure of the render, or null for an error of no known kind. */
function codeOf(error: unknown): string | null {
  if (error instanceof PdfRendererError) return error.code;
  if (error instanceof PrintRenderError) return error.code;
  if (error instanceof PrintStrictError) return error.code;
  if (error instanceof OutputStoreMissingError) return error.code;
  return null;
}

/** The payload's ids: the output, and the logo when the payload holds a UUID. */
function payloadOf(payload: Json | undefined): { outputId: string; logoFileId: string | null } {
  const p = (payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {}) as {
    [key: string]: Json;
  };
  const outputId = isUuid(p.outputId) ? p.outputId.toLowerCase() : '';
  const logoFileId = isUuid(p.logoFileId) ? p.logoFileId.toLowerCase() : null;
  return { outputId, logoFileId };
}

/** A change of the job on the output `outputId`, as the system actor of the run. */
function outputChange<T>(
  ctx: JobContext,
  outputId: string,
  action: string,
  apply: (tx: TenantWriteTx) => Promise<T | null>,
  audit: (result: T) => Json,
  topic: string,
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
    events: () => [{ topic, payload: { outputId } }],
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
        'print.render_started',
        (tx) => claimOutput(tx, { outputId: row.id, userId: row.userId }),
        (r): Json => ({ outputId: r.id, attempt: ctx.attempt }),
        'print.render_started',
      ),
    ),
  );
}

/** The person's row failed with `code`, in the run's `ctx.commit`. */
function fail(ctx: JobContext, row: OutputRow, code: string): Promise<OutputRow | null> {
  return changed(() =>
    ctx.commit(
      outputChange(
        ctx,
        row.id,
        'print.render_failed',
        (tx) => failOutput(tx, { outputId: row.id, userId: row.userId, code }),
        (r): Json => ({ outputId: r.id, error: code }),
        'print.render_failed',
      ),
    ),
  );
}

/** One run of `print.render`. */
export async function printRenderRun(ctx: JobContext): Promise<JobResult> {
  const { outputId, logoFileId } = payloadOf(ctx.event?.payload);
  if (!outputId) return;
  // Step 1: the row of this tenant; anything but a print being made ends quietly.
  const found = await readOutput(ctx.db, outputId);
  if (!found || (found.state !== 'queued' && found.state !== 'running')) return;
  if (found.source !== 'print' || found.format !== 'pdf' || !found.recordId) return;
  const claimed = await claim(ctx, found);
  if (!claimed?.fileId || !claimed.recordId) return;
  const fileId = claimed.fileId;

  // Step 3, outside any transaction.
  let file: StoredOutputFile;
  let permVersion: number;
  try {
    if (!objectStore()) throw new OutputStoreMissingError();
    const rendered = await renderDocumentPdf(ctx.db, {
      tenantId: ctx.tenantId,
      userId: claimed.userId,
      pageId: claimed.pageId,
      recordId: claimed.recordId,
      lang: claimed.lang,
      timeZone: claimed.timeZone,
      logoFileId,
      signal: ctx.signal,
    });
    permVersion = rendered.permVersion;
    file = await storeOutputFile(
      ctx.tenantId,
      fileId,
      rendered.pdf,
      PDF_CONTENT_TYPE,
      `${fileId}.pdf`,
    );
  } catch (error) {
    const code = codeOf(error);
    if (code !== null && PRINT_FAIL_AT_ONCE.includes(code)) {
      await fail(ctx, claimed, code);
      return;
    }
    // Tried again by the queue; the last attempt leaves the row failed with its code first.
    if (ctx.lastAttempt && !waitsForDatabase(error))
      await fail(ctx, claimed, code ?? PRINT_FAILED_CODE);
    throw error;
  }

  // Step 4: the file row, the output done, the audit and the event in one commit.
  await changed(() =>
    ctx.commit(
      outputChange(
        ctx,
        claimed.id,
        'print.rendered',
        (tx) =>
          finishOutput(tx, { outputId: claimed.id, userId: claimed.userId, file, permVersion }),
        (r): Json => ({ outputId: r.id, bytes: file.size }),
        'print.rendered',
      ),
    ),
  );
}

/** Defines `print.render` on queue `pdf`, unless this process knows it already. */
export function registerPrintRenderJob(): void {
  if (jobByName(PRINT_RENDER_JOB)) return;
  defineJob({
    name: PRINT_RENDER_JOB,
    queue: 'pdf',
    feature: 'print.templates',
    handler: (ctx) => printRenderRun(ctx),
  });
}
