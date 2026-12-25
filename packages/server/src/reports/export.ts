// `exportReport` (design part 10, 2.25 to 2.27 and 4.3 "Server"): the file of one report output,
// made as the person who asked. The output row is read in the job's tenant (`source = 'report'`),
// the person's access is built by `printAccess` (T07A's `recipientAccess`: null for someone who
// is no longer a member, `print_member_missing`), and the page is built by `buildPrint`'s root
// `report` with the row's language, time zone, variables and format: this file has no scope,
// registry or notice code of its own. A PDF is rendered by `renderPdf` after every read has
// ended (no transaction is open while it runs); a spreadsheet is written by `buildXlsx`. Nothing
// here reads as the system. Like a server PDF, the file is built under the person's `export`
// rules (`exportAccess`): a record they may read but not export is in no row and no figure.
//
// The records are read on the tenant's reporting copy when one is configured and usable (design
// part 32, 2.14): through a second store of the same export access (`exportAccess`)
// that differs only in its `db`, and the file says "Data as of". A copy that says "still being
// prepared" is not the last word: the document is built again on the database itself.
// For a tenant with `totals.rollups` both stores may answer totals from stored totals
// (permissions.md §5.2), and a block that got one says "Figures as of".
// Everything else (the output row, the access, images) is read, and everything is written, on
// the database itself: a reporting handle never writes.
//
// One export has 15 seconds from its start (design 2.25): the loader stops at the deadline
// (`PrintDeadlineError`), the renderer gets the time left, and a build or a workbook that ends
// past it, or a document or workbook over the limits of `@erp/print`, is `report_too_large`.
// The tenant must still have `reports.pages` (`report_feature_off`); the job's own feature
// `reports.export` is checked by `@erp/jobs` before the run.
import { getTenantDb, type Json, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { type BuiltDocument, PrintLimitError } from '@erp/print';
import { buildXlsx } from '@erp/print/xlsx';
import type { RecordStore } from '@erp/records';
import type { ScopeValue } from '@erp/records/expr';
import { renderPdf } from '../adapters/pdf.ts';
import { permissionsVersion, TOTALS_ROLLUPS_FEATURE } from '../context.ts';
import { exportAccess, printAccess } from '../print/access.ts';
import { type BuildNotice, type BuiltPrint, buildPrint } from '../print/build.ts';
import { PrintDeadlineError, PrintRenderError } from '../print/load.ts';
import {
  type OutputFormat,
  PDF_CONTENT_TYPE,
  readOutput,
  XLSX_CONTENT_TYPE,
} from '../print/outputs.ts';
import { stillPreparing, trackingAsOf } from '../reporting-as-of.ts';

/** How long one export may take from its start (design 2.25). */
export const REPORT_EXPORT_MS = 15_000;

/** The feature a report page needs; without it an export is `report_feature_off`. */
export const REPORT_PAGES_FEATURE = 'reports.pages';

export type ReportExportCode = 'report_too_large' | 'report_feature_off' | 'report_output_missing';

/**
 * An export that cannot give a file: past its deadline or over a limit (`report_too_large`), a
 * tenant without report pages (`report_feature_off`), or no report output of that id in the
 * tenant (`report_output_missing`, which fails no row: there is none).
 */
export class ReportExportError extends Error {
  constructor(
    readonly code: ReportExportCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'ReportExportError';
  }
}

export interface ExportReportInput {
  outputId: string;
  /** The instant of the build (the scope's `now` and `today`); default now. */
  now?: Date | undefined;
  /** The time the export may take; default `REPORT_EXPORT_MS`. */
  deadlineMs?: number | undefined;
  /** Aborts the renderer (the job's signal). */
  signal?: AbortSignal | undefined;
}

export interface ExportedReport {
  bytes: Uint8Array;
  contentType: string;
  /** Catalog keys and counts only. */
  notices: BuildNotice[];
  /** The `permissionsVersion` of the access the file was built with (design 2.19, T10AS12). */
  permVersion: number;
}

/** The stored variables of a row: names with a text, number, boolean or null value. */
function varsOf(stored: Json): Record<string, ScopeValue> {
  const out: Record<string, ScopeValue> = {};
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return out;
  for (const [name, value] of Object.entries(stored)) {
    if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean'
    ) {
      out[name] = value;
    }
  }
  return out;
}

const tooLarge = () => new ReportExportError('report_too_large');

/** `run`, with a passed deadline or a limit of `@erp/print` as `report_too_large`. */
async function inLimits<T>(run: () => Promise<T> | T): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof PrintDeadlineError || error instanceof PrintLimitError) throw tooLarge();
    throw error;
  }
}

/**
 * `store` as a store of the same reads that remembers a refusal "still being prepared" when
 * `counts()` says it is the copy's: a block built after it would be empty (`whyEmpty` of
 * `print/load.ts`), so the document is not used and the later reads are refused at once, which
 * leaves the time to the database itself. An export writes nothing through a store.
 */
function noticingRefusal(
  store: RecordStore,
  counts: () => boolean,
): { store: RecordStore; refused: () => boolean } {
  let refusal: { error: unknown } | null = null;
  const noticed =
    <A extends unknown[], R>(read: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (refusal && counts()) throw refusal.error;
      try {
        return await read(...args);
      } catch (error) {
        if (stillPreparing(error)) refusal ??= { error };
        throw error;
      }
    };
  return {
    store: {
      ...store,
      list: noticed(store.list),
      get: noticed(store.get),
      totals: noticed(store.totals),
      labels: noticed(store.labels),
      getMany: noticed(store.getMany),
      computed: noticed(store.computed),
    },
    refused: () => refusal !== null && counts(),
  };
}

/**
 * The file of the report output `outputId` of the tenant of `db`, built as the row's person.
 * Throws `ReportExportError`, `PrintRenderError` (`print_member_missing`,
 * `print_template_missing`) and `PdfRendererError` of the renderer. Call it outside any
 * transaction.
 */
export async function exportReport(
  db: TenantDb,
  input: ExportReportInput,
): Promise<ExportedReport> {
  const deadline = Date.now() + (input.deadlineMs ?? REPORT_EXPORT_MS);
  const inTime = () => {
    if (Date.now() > deadline) throw tooLarge();
  };
  const row = await readOutput(db, input.outputId);
  if (row?.source !== 'report') throw new ReportExportError('report_output_missing');
  const tenantId = db.tenantId;
  const features = (await platformApi().tenant_runtime(tenantId))?.features ?? [];
  if (!features.includes(REPORT_PAGES_FEATURE)) throw new ReportExportError('report_feature_off');

  // As the row's person only: their roles now, their store.
  const requestId = newId();
  const found = await printAccess(db, tenantId, row.userId, requestId);
  if (!found) throw new PrintRenderError('print_member_missing');
  // The file is an export (design part 12, 2.14): rows, figures and totals come only from records
  // whose type's `read` and `export` both hold for the person, as a server PDF does.
  const actor = { userId: row.userId, staffId: null, requestId };
  const options = { rollups: features.includes(TOTALS_ROLLUPS_FEATURE) };
  const exporting = exportAccess(db, found.access, actor, options);
  const format: OutputFormat = row.format === 'xlsx' ? 'xlsx' : 'pdf';
  const build = (store: RecordStore, dataAsOf?: () => Date | null): Promise<BuiltPrint> =>
    buildPrint({
      access: { ...found.access, features, policy: exporting.policy },
      store,
      db,
      tenantId,
      userId: row.userId,
      pageId: row.pageId,
      vars: varsOf(row.vars),
      lang: row.lang || found.locale || 'en',
      timeZone: row.timeZone || 'UTC',
      root: 'report',
      format,
      deadline,
      now: input.now,
      dataAsOf,
    });
  const copy = trackingAsOf(getTenantDb(tenantId, undefined, { copy: 'reporting' }));
  // When every read ran on the database itself (no usable copy), its refusal is the last word.
  const onCopy = noticingRefusal(
    exportAccess(copy.db, found.access, actor, options).store,
    () => !copy.databaseOnly(),
  );
  const built: BuiltPrint = await inLimits(async () => {
    try {
      const read = await build(onCopy.store, copy.dataAsOf);
      if (!onCopy.refused()) return read;
    } catch (error) {
      if (!onCopy.refused()) throw error;
    }
    return build(exporting.store);
  });
  inTime();
  const permVersion = permissionsVersion(
    found.access.config.heldRoleIds,
    found.access.configVersion,
  );

  if (format === 'xlsx') {
    const bytes = await inLimits(() => buildXlsx(built.sheets ?? []));
    inTime();
    return { bytes, contentType: XLSX_CONTENT_TYPE, notices: built.notices, permVersion };
  }

  const document: BuiltDocument | null = built.document;
  if (!document) throw new PrintRenderError('print_template_missing');
  // Every read above has ended: the renderer runs with no transaction open, for the time left.
  const left = deadline - Date.now();
  if (left <= 0) throw tooLarge();
  const rendered = await renderPdf({
    document,
    timeoutMs: left,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  return {
    bytes: rendered.pdf,
    contentType: PDF_CONTENT_TYPE,
    notices: built.notices,
    permVersion,
  };
}
