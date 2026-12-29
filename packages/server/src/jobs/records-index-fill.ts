// The job `records.index.fill` (docs/design/part-02.md 2.16 and section 4, "Jobs"): the
// background fill of the shared record index runs on queue `bulk`, started by the event
// `config.published` (a publish may flag a field `indexed`), with the schedule
// `records.index.fill` every hour as the safety net. One run, for the tenant of the queue job:
// 1. loads the tenant's published schema and gives every flagged, supported field its state row
//    (`ensureRecordIndexFields`, a read and a write only when a row is missing);
// 2. fills with `fillRecordIndex` within 5 seconds: pages of at most `FILL_PAGE` records, each its
//    own `commitChange`, so a run can stop at any moment and the next one continues at the state
//    row's `fill_after`. A save racing a page keeps its entry (part 1's page locks `for share`).
// Before both, for the event a tenant restore queued (`{ restoreRun }`; server-admin, restore/swap.ts),
// it deletes the entries of the records whose deletion the restore kept (`dropDeletedEntries`): only
// the tenant's own role writes the index.
// It returns `{ again: { afterSeconds: 60 } }` while part 1's 60-second rule holds every open
// field, `{ again: {} }` (at once) while fields remain, and nothing once every flagged field is
// ready. Each run fills at least one page before its time is checked, so the `again` loop always
// progresses; a field that cannot be filled (its type gone, an unsupported type) is dropped by
// `fillRecordIndex`, never retried. The online step `0101_launch_record_index_fill` calls the same
// two functions of `@erp/records` directly.
import type { TenantDb } from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  onEvent,
} from '@erp/jobs';
import {
  dropDeletedEntries,
  ensureRecordIndexFields,
  FILL_DELAY_MS,
  type FillBudget,
  type FillResult,
  fillRecordIndex,
  type SchemaView,
} from '@erp/records';
import { defaultSchemaOf } from '../usage-sweep.ts';

export const RECORD_INDEX_FILL_JOB = 'records.index.fill';
export const RECORD_INDEX_FILL_SCHEDULE = 'records.index.fill';
/** The event that starts the job: a publish (or rollback, provision, upgrade) of the configuration. */
export const RECORD_INDEX_FILL_TOPIC = 'config.published';
/** How often the schedule runs the job for each tenant (the safety net). */
export const RECORD_INDEX_FILL_EVERY_SECONDS = 3_600;
/** The time one run aims at; the runner cuts a run at 20 seconds. */
export const RECORD_INDEX_FILL_RUN_MS = 5_000;
/** The delay of the next run while the 60-second rule makes the fill wait. */
export const RECORD_INDEX_FILL_WAIT_SECONDS = FILL_DELAY_MS / 1_000;

/** What one run did; given to `onRun` (tests and measurements). */
export interface RecordIndexFillRun {
  tenantId: string;
  /** The state rows pass 1 added in this run. */
  ensured: number;
  fill: FillResult;
  /** The time the run took, in milliseconds. */
  ms: number;
}

export interface RecordIndexFillOptions {
  /** The clock of the 60-second rule; default the database's own clock. */
  now?: () => Date;
  /** The record types of a tenant; default the published configuration (none when it has none). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** The time one run aims at; default 5 seconds. */
  runMs?: number;
  /** Called after every run with what it did, and waited for (tests and measurements). */
  onRun?: (run: RecordIndexFillRun) => void | Promise<void>;
}

/**
 * The budget of one run: it ends `runMs` after `started` or when the runner aborts the run, but
 * never before the first page, so every run that finds a due field moves it on.
 */
export function runBudget(started: number, runMs: number, signal?: AbortSignal): FillBudget {
  let asked = 0;
  const left = () => Math.max(0, runMs - (Date.now() - started));
  return {
    remainingMs: left,
    expired: () => {
      asked += 1;
      if (signal?.aborted) return true;
      return asked > 1 && left() <= 0;
    },
  };
}

/** One run for the tenant of `db`: pass 1, then the fill within the run's time. */
export async function fillTenantIndexOnce(
  db: TenantDb,
  options: RecordIndexFillOptions = {},
  signal?: AbortSignal,
): Promise<RecordIndexFillRun> {
  const started = Date.now();
  const view = await (options.schemaOf ?? defaultSchemaOf)(db.tenantId);
  const added = await ensureRecordIndexFields(db, view);
  const fill = await fillRecordIndex(
    db,
    view,
    runBudget(started, options.runMs ?? RECORD_INDEX_FILL_RUN_MS, signal),
    options.now ? { now: options.now } : {},
  );
  return { tenantId: db.tenantId, ensured: added.length, fill, ms: Date.now() - started };
}

/** What the queue does next after a run: wait for the 60-second rule, continue, or stop. */
export function nextOf(fill: FillResult): JobResult {
  if (fill.done) return;
  if (fill.waiting) return { again: { afterSeconds: RECORD_INDEX_FILL_WAIT_SECONDS } };
  return { again: {} };
}

/** The restore run whose kept deletions the event is about (`{ restoreRun }`), or null. */
function restoreRunOf(ctx: JobContext): string | null {
  if (ctx.event?.topic !== `job.${RECORD_INDEX_FILL_JOB}`) return null;
  const run = (ctx.event.payload as { restoreRun?: unknown } | null)?.restoreRun;
  return typeof run === 'string' ? run : null;
}

/** The handler of `records.index.fill`. Of the event only a restore's `restoreRun` is read. */
export async function fillRecordIndexJob(
  ctx: JobContext,
  options: RecordIndexFillOptions = {},
): Promise<JobResult> {
  const restoreRun = restoreRunOf(ctx);
  if (restoreRun !== null) await dropDeletedEntries(ctx.db, restoreRun);
  const run = await fillTenantIndexOnce(ctx.db, options, ctx.signal);
  await options.onRun?.(run);
  return nextOf(run.fill);
}

/**
 * Defines `records.index.fill`, its event and its schedule, unless this process knows the job
 * already. `options` is read at every run (tests pass a clock or a shorter run).
 */
export function registerRecordIndexFillJob(options: RecordIndexFillOptions = {}): void {
  if (jobByName(RECORD_INDEX_FILL_JOB)) return;
  const job = defineJob({
    name: RECORD_INDEX_FILL_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => fillRecordIndexJob(ctx, options),
  });
  onEvent(RECORD_INDEX_FILL_TOPIC, job);
  defineSchedule({
    name: RECORD_INDEX_FILL_SCHEDULE,
    job,
    everySeconds: RECORD_INDEX_FILL_EVERY_SECONDS,
    mayWait: true,
  });
}
