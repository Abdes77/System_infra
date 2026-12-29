// The jobs of the record store (docs/design/part-03.md section 4.6). T03S05: the daily sweep of
// the command log, `records.commands.sweep`, which deletes the repeat-safe commands older than 14
// days (records.md §6.14) of the tenant it runs for. T03S07: `records.links.apply`, which takes
// every `record.deleted` and applies the delete rules `clear` and `cascade` of the fields that
// pointed at the deleted record (design D9). T03S08: `records.unique.build { fieldId }`, which
// builds the unique keys of a field's existing records, or deletes the keys of a field that is no
// longer enforced (design D10). T03S10: `records.number.fill { fieldId }`, which numbers the
// existing records of a field with `autoNumber`, oldest first (design D11).
import { type Change, commitChange, sweepCommands } from '@erp/db';
import {
  defineJob,
  defineSchedule,
  type JobContext,
  type JobResult,
  jobByName,
  jobEvent,
  onEvent,
} from '@erp/jobs';
import {
  applyDeleteRules,
  buildUniqueKeys,
  fillNumbers,
  isLinkTarget,
  NUMBER_FILL_JOB,
  reconcileFieldSettings,
  type SchemaView,
  UNIQUE_BUILD_JOB,
} from '@erp/records';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { defaultSchemaOf } from '../usage-sweep.ts';

export const COMMANDS_SWEEP_JOB = 'records.commands.sweep';
/** Once a day per tenant. */
export const COMMANDS_SWEEP_EVERY_SECONDS = 86_400;

/**
 * The handler of `records.commands.sweep`: the tenant's commands older than 14 days, deleted in
 * batches of 5,000, each batch one change through `ctx.commit`. It reads nothing of the event:
 * the tenant is the one of the run. Running it twice deletes nothing the second time.
 */
export async function sweepCommandLog(ctx: JobContext): Promise<void> {
  await sweepCommands(ctx.db, undefined, (change) => ctx.commit(change));
}

export const LINKS_APPLY_JOB = 'records.links.apply';
// Never a reason to ask before a save: the job applies the delete rules and takes
// `record.deleted` only, which no save writes.
registerRecordReaction(LINKS_APPLY_JOB, async () => false);
/** The pointing records handled per call of `applyDeleteRules`. */
export const LINKS_APPLY_PAGE = 200;
/** The work of one run: well within the runner's time limit of 20 seconds. */
export const LINKS_APPLY_SLICE_MS = 15_000;

export interface LinksApplyOptions {
  /** The published schema of a tenant; default `defaultSchemaOf`. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** Pointing records per page; default 200. */
  page?: number;
  /** The work of one run in milliseconds before it continues with `again`; default 15,000. */
  sliceMs?: number;
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The deleted record an event names: `{ typeId, id }` (`record.deleted`) or `{ typeId, recordId }`.
 * A tenant restore adds `cascade`, the only records the rule may still delete (F12-18).
 */
function deletedOf(
  ctx: JobContext,
): { typeId: string; recordId: string; cascade?: string[] } | null {
  const payload = ctx.event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { typeId, id, recordId, cascade } = payload as Record<string, unknown>;
  const record = id ?? recordId;
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return null;
  if (typeof record !== 'string' || !UUID.test(record)) return null;
  if (!Array.isArray(cascade)) return { typeId, recordId: record };
  const only = cascade.filter((v): v is string => typeof v === 'string' && UUID.test(v));
  return { typeId, recordId: record, cascade: only };
}

/**
 * The handler of `records.links.apply` (design part 03, D9 and 4.6): for the record a
 * `record.deleted` of this tenant names, the delete rules of the published schema in pages of 200
 * until none is left, each pointing record one system write with the request id
 * `records.links.apply:<event id>`. When no `reference` or `multiReference` field targets the
 * type it ends at once. After about 15 seconds of work, or once the run is cut off, it ends with
 * `again` and the next run goes on where the rows say. The time is looked at between pages, so a
 * page is started only when one as long as the longest page of this run still ends within the
 * slice: a run whose pages are slow ends early and is not cut off by the runner's limit, which
 * would use up one of the event's attempts each time. A payload that names no deleted record of
 * this tenant changes nothing, and a second run of the same event finds nothing left to do.
 *
 * The writes are committed with `commitChange(ctx.db, …)`, not `ctx.commit`: `ctx.commit` records
 * the event done with its first write, and a continuation queued with `again` would then be
 * skipped. The runner records the event done when a run ends without `again`; until then the
 * link rows are the cursor, and every write can be made again without harm.
 */
export async function applyLinkRules(
  ctx: JobContext,
  options: LinksApplyOptions = {},
): Promise<JobResult> {
  const deleted = deletedOf(ctx);
  if (!deleted) return;
  const schema = await (options.schemaOf ?? defaultSchemaOf)(ctx.tenantId);
  if (!isLinkTarget(schema, deleted.typeId)) return;
  const page = options.page ?? LINKS_APPLY_PAGE;
  const sliceMs = options.sliceMs ?? LINKS_APPLY_SLICE_MS;
  const clock = options.clock ?? Date.now;
  const started = clock();
  let pageStarted = started;
  let longestPage = 0;
  const commit = <T>(change: Change<T>): Promise<T> => {
    // A run that was cut off writes nothing more; the continuation or the retry goes on.
    if (ctx.signal.aborted) return Promise.reject(new Error('records.links.apply: run cut off'));
    return commitChange(ctx.db, change);
  };
  for (;;) {
    const { more } = await applyDeleteRules(
      { db: ctx.db, schema, commit, requestId: ctx.idempotencyKey },
      { ...deleted, limit: page },
    );
    if (!more) return;
    const now = clock();
    longestPage = Math.max(longestPage, now - pageStarted);
    pageStarted = now;
    // Another page only when it would still end within the slice.
    if (ctx.signal.aborted || now - started + longestPage >= sliceMs) {
      return { again: { afterSeconds: 0 } };
    }
  }
}

export { UNIQUE_BUILD_JOB };
/** Records per page of `buildUniqueKeys`. */
export const UNIQUE_BUILD_PAGE = 500;
/** The work of one run: well within the runner's time limit of 20 seconds. */
export const UNIQUE_BUILD_SLICE_MS = 15_000;

export interface UniqueBuildOptions {
  /** The published schema of a tenant; default `defaultSchemaOf`. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** Records per page; default 500. */
  page?: number;
  /** The work of one run in milliseconds before it continues with `again`; default 15,000. */
  sliceMs?: number;
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
}

/** The field an event of `records.unique.build` names: `{ fieldId }`. */
function fieldOf(ctx: JobContext): string | null {
  const payload = ctx.event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const { fieldId } = payload as Record<string, unknown>;
  return typeof fieldId === 'string' && UUID.test(fieldId) ? fieldId : null;
}

/**
 * The handler of `records.unique.build { fieldId }` (design part 03, D10 and 4.6): loads the
 * published schema and calls `buildUniqueKeys` page after page (500 records, or 5,000 keys to
 * delete) until the field is `active` or `failed` with its keys gone, or, for a field without a
 * state row, until its keys are gone. After about 15 seconds of work, or once the run is cut off,
 * it ends with `again` and the next run goes on where the state row and the keys say; a page is
 * started only when one as long as the longest page of this run still ends within the slice.
 * Each page is one system write with the request id `records.unique.build:<event id>`, committed
 * with `commitChange(ctx.db, …)` for the reason given at `applyLinkRules`. A payload that names
 * no field changes nothing, and a second run of the same event finds nothing left to do.
 */
export async function buildUniqueField(
  ctx: JobContext,
  options: UniqueBuildOptions = {},
): Promise<JobResult> {
  const fieldId = fieldOf(ctx);
  if (!fieldId) return;
  const schema = await (options.schemaOf ?? defaultSchemaOf)(ctx.tenantId);
  const page = options.page ?? UNIQUE_BUILD_PAGE;
  const sliceMs = options.sliceMs ?? UNIQUE_BUILD_SLICE_MS;
  const clock = options.clock ?? Date.now;
  const started = clock();
  let pageStarted = started;
  let longestPage = 0;
  const commit = <T>(change: Change<T>): Promise<T> => {
    if (ctx.signal.aborted) return Promise.reject(new Error('records.unique.build: run cut off'));
    return commitChange(ctx.db, change);
  };
  for (;;) {
    const { more } = await buildUniqueKeys(
      { db: ctx.db, schema, commit, requestId: ctx.idempotencyKey },
      { fieldId, limit: page },
    );
    if (!more) return;
    const now = clock();
    longestPage = Math.max(longestPage, now - pageStarted);
    pageStarted = now;
    if (ctx.signal.aborted || now - started + longestPage >= sliceMs) {
      return { again: { afterSeconds: 0 } };
    }
  }
}

export { NUMBER_FILL_JOB };
/** Records per page of `fillNumbers`. */
export const NUMBER_FILL_PAGE = 200;
/** The work of one run: well within the runner's time limit of 20 seconds. */
export const NUMBER_FILL_SLICE_MS = 15_000;

export interface NumberFillOptions {
  /** The published schema of a tenant; default `defaultSchemaOf`. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** Records per page; default 200. */
  page?: number;
  /** The work of one run in milliseconds before it continues with `again`; default 15,000. */
  sliceMs?: number;
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
}

/**
 * The handler of `records.number.fill { fieldId }` (design part 03, D11 and 4.6): loads the
 * published schema and calls `fillNumbers` page after page (200 records, oldest first) until no
 * record without a number is left. A field that is gone or has no `autoNumber`, a payload that
 * names no field and a field whose records are all numbered end at once. After about 15 seconds
 * of work, or once the run is cut off, it ends with `again` and the next run goes on where the
 * records say; a page is started only when one as long as the longest page of this run still ends
 * within the slice. Each number is one system write with the request id
 * `records.number.fill:<event id>`, committed with `commitChange(ctx.db, …)` for the reason given
 * at `applyLinkRules`. A second run of the same event finds nothing left to do.
 *
 * Records the pattern cannot number (no legal entity, or a day at the edge of the calendar) stay
 * without a number: the last page counts them and one log line names the field and the count.
 */
export async function fillNumberField(
  ctx: JobContext,
  options: NumberFillOptions = {},
): Promise<JobResult> {
  const fieldId = fieldOf(ctx);
  if (!fieldId) return;
  const schema = await (options.schemaOf ?? defaultSchemaOf)(ctx.tenantId);
  const page = options.page ?? NUMBER_FILL_PAGE;
  const sliceMs = options.sliceMs ?? NUMBER_FILL_SLICE_MS;
  const clock = options.clock ?? Date.now;
  const started = clock();
  let pageStarted = started;
  let longestPage = 0;
  const commit = <T>(change: Change<T>): Promise<T> => {
    if (ctx.signal.aborted) return Promise.reject(new Error('records.number.fill: run cut off'));
    return commitChange(ctx.db, change);
  };
  for (;;) {
    const { more, unnumbered = 0 } = await fillNumbers(
      { db: ctx.db, schema, commit, requestId: ctx.idempotencyKey },
      { fieldId, limit: page },
    );
    if (!more) {
      if (unnumbered > 0) console.info(NUMBER_FILL_JOB, { fieldId, unnumbered });
      return;
    }
    const now = clock();
    longestPage = Math.max(longestPage, now - pageStarted);
    pageStarted = now;
    if (ctx.signal.aborted || now - started + longestPage >= sliceMs) {
      return { again: { afterSeconds: 0 } };
    }
  }
}

export const FIELDS_RECONCILE_JOB = 'records.fields.reconcile';

export interface FieldsReconcileOptions {
  /** The published schema of a tenant; default `defaultSchemaOf`. */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
}

/** The jobs a `reconcileFieldSettings` plan asks for, whatever else it holds. */
function plannedJobs(plan: unknown): { job: string; fieldId: string }[] {
  if (typeof plan !== 'object' || plan === null) return [];
  const { started, stopped, numbered } = plan as {
    started?: unknown;
    stopped?: unknown;
    numbered?: unknown;
  };
  const jobs: { job: string; fieldId: string }[] = [];
  if (Array.isArray(started)) {
    for (const s of started) {
      const id = (s as { fieldId?: unknown } | null)?.fieldId;
      if (typeof id === 'string') jobs.push({ job: UNIQUE_BUILD_JOB, fieldId: id });
    }
  }
  if (Array.isArray(stopped)) {
    for (const id of stopped)
      if (typeof id === 'string') jobs.push({ job: UNIQUE_BUILD_JOB, fieldId: id });
  }
  // Every numbered field on every publish: the fill ends at once when no record lacks a number.
  if (Array.isArray(numbered)) {
    for (const id of numbered)
      if (typeof id === 'string') jobs.push({ job: NUMBER_FILL_JOB, fieldId: id });
  }
  return jobs;
}

/**
 * The handler of `records.fields.reconcile` (design part 03, D10 and 4.6), started by every
 * `config.published` (publish, rollback and upgrade): loads the published schema and calls
 * `reconcileFieldSettings`. Each field it starts or stops gets a `records.unique.build { fieldId }`
 * job in the events of the same change, so the state row and the queued build are one commit, and
 * that commit also records this event done (`ctx.commit`). Every field with `autoNumber` gets a
 * `records.number.fill { fieldId }` the same way, on every publish (design D11). The event's payload (`version`,
 * `source`) is not read: the published schema of the moment is what counts. A second run of the
 * same event is ended by the runner, which finds the event recorded done; for a schema without
 * `autoNumber` it also finds nothing that differs, so it commits nothing and queues nothing.
 */
export async function reconcileFields(
  ctx: JobContext,
  options: FieldsReconcileOptions = {},
): Promise<void> {
  const schema = await (options.schemaOf ?? defaultSchemaOf)(ctx.tenantId);
  await reconcileFieldSettings({
    db: ctx.db,
    schema,
    requestId: ctx.idempotencyKey,
    commit: <T>(change: Change<T>): Promise<T> =>
      ctx.commit({
        ...change,
        events: (plan: T) => [
          ...change.events(plan),
          ...plannedJobs(plan).map(({ job, fieldId }) => jobEvent(job, { fieldId })),
        ],
      }),
  });
}

/** Defines the record jobs and their schedules, unless this process knows them already. */
export function registerRecordJobs(
  options: {
    links?: LinksApplyOptions;
    unique?: UniqueBuildOptions;
    numbers?: NumberFillOptions;
    fields?: FieldsReconcileOptions;
  } = {},
): void {
  if (!jobByName(COMMANDS_SWEEP_JOB)) {
    const job = defineJob({
      name: COMMANDS_SWEEP_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: (ctx) => sweepCommandLog(ctx),
    });
    defineSchedule({ name: COMMANDS_SWEEP_JOB, job, everySeconds: COMMANDS_SWEEP_EVERY_SECONDS });
  }
  if (!jobByName(LINKS_APPLY_JOB)) {
    const job = defineJob({
      name: LINKS_APPLY_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: (ctx) => applyLinkRules(ctx, options.links),
    });
    onEvent('record.deleted', job);
  }
  if (!jobByName(UNIQUE_BUILD_JOB)) {
    // Started by `enqueueJob` (topic `job.records.unique.build`) after a publish (T03S09).
    defineJob({
      name: UNIQUE_BUILD_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: (ctx) => buildUniqueField(ctx, options.unique),
    });
  }
  if (!jobByName(NUMBER_FILL_JOB)) {
    // Started by `enqueueJob` (topic `job.records.number.fill`) after a publish.
    defineJob({
      name: NUMBER_FILL_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: (ctx) => fillNumberField(ctx, options.numbers),
    });
  }
  if (!jobByName(FIELDS_RECONCILE_JOB)) {
    const job = defineJob({
      name: FIELDS_RECONCILE_JOB,
      queue: 'bulk',
      feature: 'core',
      handler: (ctx) => reconcileFields(ctx, options.fields),
    });
    onEvent('config.published', job);
  }
}
