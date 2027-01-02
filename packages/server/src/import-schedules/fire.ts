// How a scheduled import fires (docs/design/part-09.md 2.43, 4.6; Q9.102, KC8): the rows of the
// outside system are fetched once, with no transaction open, and handed to the import of
// `../imports/start.ts` as the schedule's owner, with the rights the owner has now.
//
// Everything a firing writes is one `ctx.commit`, which also records its event done: the import with
// its rows and its job, the outcome, the next firing. A crash before it repeats a GET and nothing
// else; after it the event is done. The rows themselves are written exactly once by the import's
// command ids (`../jobs/records-import.ts`).
//
// The outside call takes seconds, so the commit judges again under its locks what the call was made
// for: the schedule is the one that was read, no other firing started an import meanwhile, and the
// connection still has the pin its owner agreed to. The locks are taken in the order of `arm.ts`:
// the event (`ctx.commit`), the schedule, the connection.
//
// The call asks the quota `datasources.calls_month` first and is counted in its metric once it left
// the platform, as the calls of the request path are (`dataSources.rows`, `importSchedules.preview`).
//
// A firing never ends in silence. Whatever keeps it from importing is a code in `last_code`, and the
// next firing is armed in the same commit. The schedule is paused only where going on would do in the
// owner's name what the owner did not agree to, or for an owner who may no longer have it done.
import { fairUseOf } from '@erp/config';
import {
  type JsonObject,
  platformApi,
  TenantBusyError,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { enqueueJob, type JobContext, reportableError, throttledReport } from '@erp/jobs';
import { scrubError } from '../adapters/scrub.ts';
import { connectionPin, readConnection } from '../connectors/index.ts';
import { lockConnection } from '../connectors/store.ts';
import {
  type ConnectorRowsInput,
  type ConnectorRowsResult,
  callLeft,
  connectorRows,
  DATA_SOURCE_CALLS,
} from '../datasources/index.ts';
import { cancelImport, type PreparedImport, prepareImport, writeImport } from '../imports/start.ts';
import { noteLocalUsage, quotaRefusal } from '../limits/quota.ts';
import { liveRecordsOf } from '../limits/record-count.ts';
import type { TenantState } from '../middleware/context.ts';
import { reportError } from '../middleware/report.ts';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import { recipientAccess } from '../notifications/recipient.ts';
import { RECORDS_IMPORT_JOB } from '../procedures/csv-import.ts';
import { defaultUsageWriter } from '../usage.ts';
import { clockNow } from '../workflows/clock.ts';
import { armOrPause, pauseRow } from './arm.ts';
import { definitionIssues, IMPORT_FEATURE, importTypeOf } from './definition.ts';
import { importCells, importColumns } from './map.ts';
import { type ImportScheduleRow, lockScheduleRow, readSchedule } from './row.ts';

/** The feature of scheduled imports; the job asks for it itself (`../jobs/import-schedules-fire.ts`). */
const SCHEDULED_FEATURE = 'imports.scheduled';
/** A firing gives up after this long: the runner cuts at 20 s and then refuses every commit. */
export const FIRE_DEADLINE_MS = 15_000;

export interface Firing {
  scheduleId: string;
  /** The time the firing was armed for, or `runNow` was called at. */
  at: Date;
  /** Started by `runNow`: beside the next firing, which stays as it is. */
  manual: boolean;
}

export interface FireOptions {
  /** The reader of the tenant's state; default the process's own, which keeps it 30 s. */
  runtime?: RuntimeReader;
  /** Default `FIRE_DEADLINE_MS`. */
  deadlineMs?: number;
}

/** How a firing ends: with an import, or with the code of why there is none. */
type Outcome =
  | { prepared: PreparedImport }
  | { code: string; pause?: true; transient?: boolean; rows?: number };

/** What a firing found before its outside call; it holds also when the firing is given up. */
interface Found {
  /** The unfinished import before this one, whose job is lost: the commit cancels it. */
  lostImportId?: string;
}

/** What a firing did: ids, the outcome and a count, for its audit row and its event. */
interface Fired extends JsonObject {
  ownerUserId: string;
  connectionId: string;
  importId: string | null;
  code: string | null;
  rows: number;
  status: 'active' | 'paused';
  manual: boolean;
}

/** A failure that may pass: the queue tries the firing again. It says its code and nothing else. */
class FiringError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'FiringError';
  }
}

/** The schedule is no longer the one this firing was made for: nothing is written. */
class Superseded extends Error {}

const isDue = (row: ImportScheduleRow, firing: Firing): boolean =>
  row.status === 'active' && (firing.manual || row.nextAt?.getTime() === firing.at.getTime());

/**
 * Whether an import still runs. One not finished a day after it was made is `lost`: its job is gone,
 * and the daily sweep would take a week. Measured by the database's clock, which made `created_at`.
 */
async function importState(
  tx: Pick<TenantReadTx, 'query' | 'tenantId'>,
  importId: string,
): Promise<'finished' | 'running' | 'lost'> {
  const [open] = await tx.query<{ lost: boolean }>(
    `select created_at < now() - interval '24 hours' as lost from tenant.imports
      where tenant_id = $1::uuid and id = $2::uuid and status in ('queued', 'running')`,
    [tx.tenantId, importId],
  );
  if (!open) return 'finished';
  return open.lost ? 'lost' : 'running';
}

/** Why the workspace starts no import now, or null. */
function workspaceRefusal(state: TenantState): string | null {
  // First: a read-only workspace may have lost the features to its billing policy.
  const { stage } = state.billing;
  if (state.status !== 'active' || stage === 'restricted' || stage === 'shut') {
    return 'workspace_read_only';
  }
  const on = [SCHEDULED_FEATURE, IMPORT_FEATURE].every((key) => state.features.includes(key));
  return on ? null : 'feature_off';
}

/** One `datasource_calls` item for the UTC day; a failed write is logged and swallowed. */
async function countCall(tenantId: string): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const items = [{ tenantId, day, metric: DATA_SOURCE_CALLS.metric, value: 1 }];
  try {
    await defaultUsageWriter(items);
    noteLocalUsage(tenantId, items);
  } catch (error) {
    console.error(`import_schedules: usage.write_failed ${scrubError(error)}`);
  }
}

/** `connectorRows` as the owner, counted when the call left the platform. */
async function countedRows(
  ctx: JobContext,
  ownerUserId: string,
  input: ConnectorRowsInput,
): Promise<ConnectorRowsResult> {
  const actor = { userId: ownerUserId, staffId: null, requestId: ctx.idempotencyKey };
  // An exception tells not whether the call was made: it counts.
  let left = true;
  try {
    const found = await connectorRows(ctx.db, actor, input);
    left = found.ok || callLeft(found.code);
    return found;
  } finally {
    if (left) await countCall(ctx.tenantId);
  }
}

/** Judges the schedule with the rights its owner has now, fetches the rows and prepares the import. */
async function fetchAsOwner(
  ctx: JobContext,
  row: ImportScheduleRow,
  state: TenantState,
): Promise<Outcome> {
  const { limits, features } = state;
  const owner = await recipientAccess(ctx.db, ctx.tenantId, row.ownerUserId, ctx.idempotencyKey);
  if (!owner) {
    // Also null for a workspace that stopped being active since its state was kept: no owner left.
    const now = await platformApi().tenant_runtime(ctx.tenantId);
    if (now?.status !== 'active') return { code: 'workspace_read_only' };
    return { code: 'owner_gone', pause: true };
  }
  const { access, store } = owner;
  // Who may no longer make the platform call outside does not go on doing it by night.
  if (!access.grants['config.edit.workflows']) return { code: 'owner_no_grant', pause: true };

  const connection = await readConnection(ctx.db, row.connectionId);
  if (!connection) return { code: 'connection_missing' };
  // Before the pin, which disabling changes too. Enabling it again changes it once more, so nothing
  // is called before the owner has looked at it.
  if (connection.status === 'disabled') return { code: 'connection_disabled' };
  if (connectionPin(connection) !== row.connectionPin) {
    return { code: 'connection_changed', pause: true };
  }
  const { schema, policy } = access;
  const [issue] = definitionIssues({ schema, policy, features }, connection, row);
  if (issue) return { code: issue.code };
  const known = importTypeOf(access, row.typeId);
  if (!known) return { code: 'unknown_type' };

  const { header, columns, fields } = importColumns(known.type, row.mapping);
  // Asked again at every attempt: each one is a call of its own.
  if (await quotaRefusal({ tenantId: ctx.tenantId, limits }, DATA_SOURCE_CALLS.key)) {
    return { code: 'quota_exceeded' };
  }
  const found = await countedRows(ctx, row.ownerUserId, {
    connectionId: row.connectionId,
    operation: row.operation,
    input: row.input,
    rows: row.rows,
    columns,
    maxRows: fairUseOf(limits).importRows,
    source: 'import',
    features,
  });
  if (!found.ok) return { code: found.code, transient: found.transient };
  const rows = found.rows.length;
  // The first part alone, every night, would hide that the rest is missing.
  if (found.truncated) return { code: 'too_many_rows', rows };
  if (rows === 0) return { code: 'no_rows' };

  const { matchFieldId } = row;
  let prepared: PreparedImport;
  try {
    prepared = await prepareImport({ store, schema, policy }, limits, {
      typeId: row.typeId,
      mode: matchFieldId === undefined ? 'create' : 'upsert',
      header,
      body: importCells(found.rows, fields),
      ...(matchFieldId === undefined ? {} : { matchFieldId }),
    });
  } catch (error) {
    const code = error instanceof ValidationError ? error.issues[0]?.code : undefined;
    if (code === undefined) throw error;
    return { code, rows };
  }
  const { creates } = prepared;
  const over =
    creates > 0 &&
    (await quotaRefusal(
      { tenantId: ctx.tenantId, limits, count: liveRecordsOf(ctx.tenantId) },
      'records.count',
      creates,
    ));
  return over ? { code: 'quota_exceeded', rows } : { prepared };
}

/** The whole firing before its commit; it writes nothing but the record of the outside call and its count. */
async function judge(
  ctx: JobContext,
  row: ImportScheduleRow,
  runtime: RuntimeReader,
  found: Found,
): Promise<Outcome> {
  const state = await runtime.get(ctx.tenantId);
  if (!state) return { code: 'workspace_read_only' };
  const refusal = workspaceRefusal(state);
  if (refusal !== null) return { code: refusal };

  const last = row.lastImportId;
  const before = last === null ? 'finished' : await ctx.db.read((tx) => importState(tx, last));
  if (before === 'running') return { code: 'still_running' };
  if (last !== null && before === 'lost') found.lostImportId = last;
  return fetchAsOwner(ctx, row, state);
}

/** What `work` gives within `ms`, else the outcome `timeout`; what comes later is dropped. */
async function inTime(work: Promise<Outcome>, ms: number): Promise<Outcome> {
  work.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Outcome>((resolve) => {
    timer = setTimeout(() => resolve({ code: 'timeout', transient: true }), Math.max(0, ms));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** `judge` in time; what may pass is thrown until the last attempt, whose outcome it is then. */
async function outcomeOf(
  ctx: JobContext,
  row: ImportScheduleRow,
  options: { runtime: RuntimeReader; ms: number },
): Promise<Outcome & Found> {
  const found: Found = {};
  let outcome: Outcome;
  try {
    outcome = await inTime(judge(ctx, row, options.runtime, found), options.ms);
  } catch (error) {
    // Every place of the tenant's database was taken: the runner waits and uses no attempt.
    if (error instanceof TenantBusyError || !ctx.lastAttempt) throw error;
    // The runner reports a job that failed; this one ends well, so the error is reported here.
    throttledReport(
      reportError,
      `job:${ctx.job}:failed`,
      reportableError(error, `job ${ctx.job} failed: the firing was given up`),
      { requestId: ctx.actor.requestId },
    );
    return { code: 'failed', ...found };
  }
  if ('code' in outcome && outcome.transient && !ctx.lastAttempt) {
    throw new FiringError(outcome.code);
  }
  return { ...outcome, ...found };
}

/** Writes the outcome under the locks, judged again (see the top). `seen` is the row judged. */
async function settle(
  tx: TenantWriteTx,
  firing: Firing,
  seen: ImportScheduleRow,
  outcome: Outcome & Found,
): Promise<Fired> {
  const now = clockNow();
  const row = await lockScheduleRow(tx, seen.id);
  if (!row || !isDue(row, firing) || row.version !== seen.version) throw new Superseded();

  let code = 'code' in outcome ? outcome.code : null;
  let pause = 'code' in outcome && outcome.pause === true;
  if (outcome.lostImportId !== undefined) await cancelImport(tx, outcome.lostImportId);
  let importId: string | null = null;
  if ('prepared' in outcome) {
    const same = row.lastImportId === seen.lastImportId;
    const connection = same ? await lockConnection(tx, row.connectionId, 'key share') : null;
    if (!same) {
      // Another firing, manual or due, started an import while this one was outside.
      code = 'still_running';
    } else if (!connection || connectionPin(connection) !== row.connectionPin) {
      code = 'connection_changed';
      pause = true;
    } else {
      importId = newId();
      const by = { importId, createdBy: row.ownerUserId, scheduleId: row.id };
      await writeImport(tx, outcome.prepared, by);
      await enqueueJob(tx, RECORDS_IMPORT_JOB, { importId });
    }
  }
  await tx.query(
    `update tenant.import_schedules
        set last_code = $3, last_import_id = coalesce($4::uuid, last_import_id),
            last_fired_at = $5::timestamptz
      where tenant_id = $1::uuid and id = $2::uuid`,
    [tx.tenantId, row.id, code, importId, now.toISOString()],
  );
  if (pause) {
    await pauseRow(tx, row.id);
  } else if (!firing.manual) {
    // A worker's clock may be behind: the time that fired now is never armed twice.
    const from = new Date(Math.max(now.getTime(), firing.at.getTime()));
    pause = !(await armOrPause(tx, row, from));
    if (pause) code = 'invalid_schedule';
  }
  return {
    ownerUserId: row.ownerUserId,
    connectionId: row.connectionId,
    importId,
    code,
    rows: 'prepared' in outcome ? outcome.prepared.body.length : (outcome.rows ?? 0),
    status: pause ? 'paused' : 'active',
    manual: firing.manual,
  };
}

const sharedRuntime = runtimeReader();

/** The handler of `import_schedules.fire` (see the top of this file). */
export async function fireImportSchedule(
  ctx: JobContext,
  firing: Firing,
  options: FireOptions = {},
): Promise<void> {
  const started = Date.now();
  const row = await readSchedule(ctx.db, firing.scheduleId);
  if (!row || !isDue(row, firing)) return;
  const outcome = await outcomeOf(ctx, row, {
    runtime: options.runtime ?? sharedRuntime,
    ms: (options.deadlineMs ?? FIRE_DEADLINE_MS) - (Date.now() - started),
  });
  const ids = { scheduleId: row.id, typeId: row.typeId, at: firing.at.toISOString() };
  try {
    await ctx.commit<Fired>({
      actor: ctx.actor,
      action: 'import_schedule.fire',
      object: { kind: 'import_schedule', id: row.id },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => settle(tx, firing, row, outcome),
      // Ids, a code and a count: never a cell, the input or the host. With the type, so that
      // `audit.list` cuts the count for a reader who may not read all its records.
      audit: (fired) => ({ ...ids, ...fired }),
      events: (fired) => [{ topic: 'import_schedule.fire', payload: { ...ids, ...fired } }],
    });
  } catch (error) {
    if (!(error instanceof Superseded)) throw error;
  }
}
