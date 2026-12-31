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
// that differs only in its `db`, and the file says "Data as of". The copy never costs an export its
// file: when it says "still being prepared", or its part of the time (`REPORT_COPY_SHARE`) ends, the
// document is built again, whole, on the database itself; a build of the copy that is only slow goes
// on beside it, and the first of the two that gives a whole document is the file (`firstWhole`).
// Nothing of one build reaches the file of the other, and both are builds of one instant. Reads of a
// copy that were given up may still hold a connection and a place of the tenant's cap: until they
// have ended, the tenant's next export in this process asks no copy.
// A build that met a refusal of that cap (`TenantBusyError`), or any other failure of a read that is
// no refusal of its query, gives no document, whoever holds the places and with or without a copy:
// the loader would show the failed list as an empty table and say nothing of it. The export then
// fails with that error, which the job tries again, unless a second build ran: that one's document is
// the file, or its own error the export's.
// For a tenant with `totals.rollups` both stores may answer totals from stored totals
// (permissions.md §5.2), and a block that got one says "Figures as of".
// Everything else (the output row, the access, images) is read, and everything is written, on
// the database itself: a reporting handle never writes.
//
// One export has 15 seconds from its start (design 2.25): the loader stops at the deadline
// (`PrintDeadlineError`), the renderer gets the time left, and a build or a workbook that ends
// past it (also when a time limit of the database ended its read), or a document or workbook over
// the limits of `@erp/print`, is `report_too_large`.
// The tenant must still have `reports.pages` (`report_feature_off`); the job's own feature
// `reports.export` is checked by `@erp/jobs` before the run.
import {
  getTenantDb,
  type Json,
  platformApi,
  reportingState,
  TenantBusyError,
  type TenantDb,
  TransactionTimeoutError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { type BuiltDocument, PrintLimitError } from '@erp/print';
import { buildXlsx } from '@erp/print/xlsx';
import type { RecordStore } from '@erp/records';
import type { ScopeValue } from '@erp/records/expr';
import { renderPdf } from '../adapters/pdf.ts';
import { permissionsVersion, TOTALS_ROLLUPS_FEATURE } from '../context.ts';
import { waitsForDatabase } from '../hosting/waits.ts';
import { exportAccess, printAccess } from '../print/access.ts';
import { type BuildNotice, type BuiltPrint, buildPrint } from '../print/build.ts';
import { PrintDeadlineError, PrintRenderError, whyEmpty } from '../print/load.ts';
import {
  type OutputFormat,
  PDF_CONTENT_TYPE,
  readOutput,
  XLSX_CONTENT_TYPE,
} from '../print/outputs.ts';
import { stillPreparing, type TrackedDb, trackingAsOf } from '../reporting-as-of.ts';

/** How long one export may take from its start (design 2.25). */
export const REPORT_EXPORT_MS = 15_000;

/**
 * The part of an export's time, from its start, that the build on the reporting copy has to itself.
 * A third: a copy that hangs then leaves the database itself two thirds, more than the build on the
 * copy had, and a copy that works gives almost every document sooner. Never more than a half.
 */
export const REPORT_COPY_SHARE = 1 / 3;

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
  /** The instant of every build (the scope's `now` and `today`); default the start of the export. */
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

/** What the reads of one build met that its document would not show (`noticing`). */
interface Noticed {
  store: RecordStore;
  /** The copy said "still being prepared". */
  refused: () => boolean;
  /** The first failure that is no refusal of its query: a `TenantBusyError`, a lost connection. */
  failed: () => { error: unknown } | null;
  /** Refuses every later read: the build was given up. */
  stop: () => void;
}

/**
 * `store` as a store of the same reads that remembers what the loader takes for an empty block and
 * should not: a refusal "still being prepared", when `preparing()` says it is the copy's, and every
 * error that is no refusal (`whyEmpty` of `print/load.ts`), of which the document would say
 * nothing. The document is not used then, and the later reads are refused at once, which leaves the
 * time and the places to others. An export writes nothing through a store.
 */
function noticing(store: RecordStore, preparing: () => boolean): Noticed {
  let refusal: { error: unknown } | null = null;
  let failure: { error: unknown } | null = null;
  let stopped = false;
  const noticed =
    <A extends unknown[], R>(read: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (stopped) throw new Error('the build was given up');
      if (refusal && preparing()) throw refusal.error;
      if (failure) throw failure.error;
      try {
        return await read(...args);
      } catch (error) {
        if (stillPreparing(error)) refusal ??= { error };
        if (waitsForDatabase(error) || whyEmpty(error) === null) failure ??= { error };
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
    refused: () => refusal !== null && preparing(),
    failed: () => failure,
    stop: () => {
      stopped = true;
    },
  };
}

/** How a build ended: its document or its error, and when. */
type Ended = { built: BuiltPrint; at: number } | { built: null; error: unknown; at: number };
/** A build under way. `ended` never rejects, so one that is given up rejects nowhere. */
interface Building {
  ended: Promise<void>;
  end: () => Ended | null;
}

function begin(build: () => Promise<BuiltPrint>): Building {
  let end: Ended | null = null;
  const ended = build().then(
    (built) => {
      end = { built, at: Date.now() };
    },
    (error: unknown) => {
      end = { built: null, error, at: Date.now() };
    },
  );
  return { ended, end: () => end };
}

/**
 * The failure that leaves a build without a document whatever else it says: one its store met, or a
 * refusal of the tenant's cap it ended with (the names of companies are read without the store).
 */
function failureOf(end: Ended | null, reads: Noticed): { error: unknown } | null {
  const failure = reads.failed();
  if (failure) return failure;
  return end?.built === null && end.error instanceof TenantBusyError ? { error: end.error } : null;
}

/** Whether a time limit of the database ended a read: that of its statement or its transaction. */
const ranOutOfTime = (error: unknown): boolean =>
  error instanceof TransactionTimeoutError ||
  (error as { code?: unknown } | null)?.code === '57014';

/**
 * The document of a build that ended, or its error thrown; a failure of a read comes first. One of
 * a read that a time limit of the database ended is the passed deadline when the build ended after
 * `deadline`: the next try would take as long.
 */
function resultOf(end: Ended, reads: Noticed, deadline: number): BuiltPrint {
  const failure = failureOf(end, reads) ?? (end.built === null ? { error: end.error } : null);
  if (failure) {
    if (end.at > deadline && ranOutOfTime(failure.error)) throw tooLarge();
    throw failure.error;
  }
  return end.built as BuiltPrint;
}

/** Per tenant, the exports of this process with a read of the copy given up and not yet ended. */
const readsGivenUp = new Map<string, number>();

/**
 * Gives `copy` up, and keeps the tenant in `readsGivenUp` until its last read of records has ended.
 * What the build reads on the database itself without a store (people, names of companies) is not
 * given up: that ends at the build's next look at the deadline.
 */
function giveUp(tenantId: string, copy: TrackedDb): void {
  const ended = copy.giveUp();
  if (!ended) return;
  readsGivenUp.set(tenantId, (readsGivenUp.get(tenantId) ?? 0) + 1);
  void ended.then(() => {
    const left = (readsGivenUp.get(tenantId) ?? 1) - 1;
    if (left > 0) readsGivenUp.set(tenantId, left);
    else readsGivenUp.delete(tenantId);
  });
}

/**
 * Whether the build on the reporting handle is one on the database itself, asked when its part has
 * ended: every transaction began there, or none began yet and no copy is configured.
 * `not_configured` needs no input or output, so it is known in this turn of the event loop; the
 * check of a copy that is configured may take 2 s, which the second build cannot spare.
 */
async function withoutCopy(copy: TrackedDb, databaseId: string): Promise<boolean> {
  if (copy.databaseOnly()) return true;
  if (copy.earliest() !== null) return false;
  return Promise.race([
    reportingState(databaseId).then((state) => state.reason === 'not_configured'),
    new Promise<boolean>((resolve) => setImmediate(() => resolve(false))),
  ]);
}

interface TwoBuilds {
  tenantId: string;
  databaseId: string;
  copy: TrackedDb;
  onCopy: Noticed;
  onDatabase: Noticed;
  buildOnCopy: () => Promise<BuiltPrint>;
  buildOnDatabase: () => Promise<BuiltPrint>;
  /** When the part of the copy ends, and the export's deadline (ms since the epoch). */
  partEnds: number;
  deadline: number;
}

/**
 * The document of an export that may read a copy. The build on the copy runs alone until its part
 * ends; an error of its own before that is the export's, and so is a refusal of the tenant's cap:
 * a second build would ask for the same places. When the copy refused, or the build has not ended by
 * then, the second build runs on the database itself, and the first of the two that gives a whole
 * document wins. When neither does, the second has the last word: its error is the export's, a
 * refusal of the cap only when that build met it itself. One that only the copy's build met says
 * nothing of the export: the job tries it again without using an attempt, so an export that is
 * really too large would run again and again. What is still under way at the end is given up.
 */
async function firstWhole(builds: TwoBuilds): Promise<BuiltPrint> {
  const { copy, onCopy, onDatabase, deadline } = builds;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const until = (at: number) =>
    new Promise<void>((resolve) => {
      timers.push(setTimeout(resolve, Math.max(0, at - Date.now())));
    });
  try {
    const first = begin(builds.buildOnCopy);
    await Promise.race([first.ended, until(builds.partEnds)]);
    if (!first.end() && (await withoutCopy(copy, builds.databaseId))) await first.ended;
    const alone = first.end();
    if (alone && (failureOf(alone, onCopy) || !onCopy.refused())) {
      return resultOf(alone, onCopy, deadline);
    }

    const second = begin(builds.buildOnDatabase);
    const ofCopy = (): BuiltPrint | null => {
      const end = first.end();
      return end && end.at <= deadline && !onCopy.refused() && !onCopy.failed() ? end.built : null;
    };
    await Promise.race([first.ended, second.ended]);
    const sooner = ofCopy();
    if (sooner) return sooner;
    // Either the second has ended, or the first has, without a document.
    await second.ended;
    const last = second.end() as Ended;
    if (last.built && !onDatabase.failed()) return last.built;
    if (!first.end()) await Promise.race([first.ended, until(deadline)]);
    const late = ofCopy();
    if (late) return late;
    return resultOf(last, onDatabase, deadline);
  } finally {
    for (const timer of timers) clearTimeout(timer);
    onCopy.stop();
    onDatabase.stop();
    giveUp(builds.tenantId, copy);
  }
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
  const startedAt = Date.now();
  const timeMs = input.deadlineMs ?? REPORT_EXPORT_MS;
  const deadline = startedAt + timeMs;
  const inTime = () => {
    if (Date.now() > deadline) throw tooLarge();
  };
  const row = await readOutput(db, input.outputId);
  if (row?.source !== 'report') throw new ReportExportError('report_output_missing');
  const tenantId = db.tenantId;
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (!runtime?.features.includes(REPORT_PAGES_FEATURE)) {
    throw new ReportExportError('report_feature_off');
  }
  const { features } = runtime;
  // One for both builds: around midnight two of their own could cover two different days.
  const now = input.now ?? new Date(startedAt);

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
      now,
      dataAsOf,
    });
  const buildWithCopy = (): Promise<BuiltPrint> => {
    const copy = trackingAsOf(getTenantDb(tenantId, undefined, { copy: 'reporting' }), db);
    const onCopy = noticing(
      exportAccess(copy.db, found.access, actor, options).store,
      // When every read ran on the database itself (no usable copy), its refusal is the last word.
      () => !copy.databaseOnly(),
    );
    const onDatabase = noticing(exporting.store, () => false);
    return firstWhole({
      tenantId,
      databaseId: runtime.databaseId,
      copy,
      onCopy,
      onDatabase,
      buildOnCopy: () => build(onCopy.store, copy.dataAsOf),
      buildOnDatabase: () => build(onDatabase.store),
      partEnds: startedAt + timeMs * REPORT_COPY_SHARE,
      deadline,
    });
  };
  // While a read given up may still hold a connection and a place: once, on the database itself.
  const buildWithoutCopy = async (): Promise<BuiltPrint> => {
    const reads = noticing(exporting.store, () => false);
    const only = begin(() => build(reads.store));
    await only.ended;
    return resultOf(only.end() as Ended, reads, deadline);
  };
  const built: BuiltPrint = await inLimits(() =>
    readsGivenUp.has(tenantId) ? buildWithoutCopy() : buildWithCopy(),
  );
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
  // Every read of this document has ended: the renderer runs with no transaction of it open, for
  // the time left (one read of a build that was given up may still be ending).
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
