// The job `totals.sync` (docs/design/part-32.md 2.9, track TS9B): builds the stored totals of a
// tenant with the feature `totals.rollups` and keeps them up to date. One loop per tenant: a run
// works for at most `SLICE_MS`, then asks for the next one, at once while work is left and after
// `TOTALS_SYNC_SECONDS` when none is. The schedule of 60 seconds starts the loop, and again after a
// crash; the queue's keys keep it single (`loop` in `JobResult`, packages/jobs/src/registry.ts).
//
// A run, in this order: it replaces the rollups that can no longer be trusted, brings every active
// one up to date with the change log (the one waiting longest first), builds, and deletes the data
// of those switched off. So a save never waits for a build.
//
// Every change takes the tenant's lock first and reads the rollups again under it. When the lock is
// held elsewhere (staff, the plan, a restore), or a rollup was switched off meanwhile, the run ends
// without an error and counts as work left. A value the database refuses sets its rollup `failed`
// and the others go on: the log line holds ids and the error's code, never its message, which
// quotes the value. A rollup whose stored rows do not hold what its members say (`TotalsMismatch`)
// is replaced by a new one, as the daily check would, and the others go on: left as it was, every
// run would fail on it first and none of the tenant's rollups would be kept up to date. A run
// started by an event returns no `again`: its first change closes the event, and the continuation
// would be skipped (see formula-recalc.ts).
import type { Json, TenantWriteTx } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import type { RecordTypeDef, SchemaView } from '@erp/records';
import {
  ACTIVE,
  buildBatch,
  isActive,
  isDataError,
  lockTotals,
  type PassPosition,
  purgeBatch,
  readPass,
  rebuildReasonOf,
  rebuildRollups,
  type StoredRollup,
  setRollupState,
  storedRollups,
  syncBatch,
  syncNeeded,
  TotalsBusy,
  TotalsMismatch,
} from '@erp/records/rollup-maintenance';
import { TOTALS_BATCH, TOTALS_SYNC_SECONDS } from '@erp/records/rollup-plan';
import { registerRecordReaction } from '../assistant/reactions.ts';
import { SLICE_MS } from '../limits/bulk.ts';
import { defaultSchemaOf } from '../usage-sweep.ts';
import { runBudget } from './records-index-fill.ts';

export const TOTALS_SYNC_JOB = 'totals.sync';
/** How often the schedule starts the loop of a tenant that has none. */
export const TOTALS_SYNC_EVERY_SECONDS = 60;
export const TOTALS_SYNC_TOPIC = 'totals.synced';
/** One change covers at most this many batches of `TOTALS_BATCH` records. */
export const TOTALS_CHANGE_BATCHES = 5;
/** A change begins no further batch after this time: a transaction may last 5 seconds. */
export const TOTALS_CHANGE_MS = 2_000;

// Never a reason to ask before a save: the job writes sums of saved records only, and nothing takes
// its event, so it starts nothing else and reaches nobody.
registerRecordReaction(TOTALS_SYNC_JOB, async () => false);

/** What a run did, by name: counts only. */
export type TotalsCounts = Record<string, number>;

/** What one run did and left; given to `onRun` (tests and measurements). */
export interface TotalsRun {
  tenantId: string;
  /** What each change of the run did, in order. */
  changes: TotalsCounts[];
  /** Work was left when the run ended. */
  left: boolean;
  /** The tenant has a rollup in `building` or `live`. */
  active: boolean;
  /** The time the run took, in milliseconds. */
  ms: number;
}

export interface TotalsJobOptions {
  /** The record types of a tenant; default the published configuration (none when it has none). */
  schemaOf?: (tenantId: string) => Promise<SchemaView>;
  /** The time one run works; default `SLICE_MS`. */
  sliceMs?: number;
}

export interface TotalsSyncOptions extends TotalsJobOptions {
  /** Called after every run with what it did, and waited for (tests and measurements). */
  onRun?: (run: TotalsRun) => void | Promise<void>;
}

const OFF = ['disabled', 'failed'] as const;
/** A rollup that is switched off and still holds copies of records. */
export const holdsData = (r: StoredRollup) => !isActive(r) && r.memberCount + r.rowCount > 0;

/** One run: its context, the time it has left, and what it has done. */
export interface TotalsWork {
  ctx: JobContext;
  /** The audit action and the event's topic of its changes. */
  name: { action: string; topic: string };
  /** False when first asked, so every run moves its work on. */
  expired: () => boolean;
  changes: TotalsCounts[];
  /** The rollups this run set `failed` or replaced: nothing more to do for them but the deletion. */
  failed: Set<string>;
  /** The record types of the run, once read: a replaced rollup gets its hash against them. */
  schema?: SchemaView;
}

export function startWork(
  ctx: JobContext,
  name: TotalsWork['name'],
  sliceMs: number = SLICE_MS,
): TotalsWork {
  const { expired } = runBudget(Date.now(), sliceMs, ctx.signal);
  return { ctx, name, expired, changes: [], failed: new Set() };
}

/**
 * One change of stored totals under the tenant's lock, with the counts `apply` answers as its audit
 * detail and the payload of its one event. Throws `TotalsBusy` when the lock is held elsewhere.
 */
export async function changeTotals(
  work: TotalsWork,
  apply: (tx: TenantWriteTx) => Promise<TotalsCounts>,
): Promise<void> {
  const { ctx, name } = work;
  const counts = await ctx.commit<TotalsCounts>({
    actor: ctx.actor,
    action: name.action,
    object: { kind: 'totals', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await lockTotals(tx, 'try');
      return apply(tx);
    },
    audit: (done): Json => ({ ...done }),
    events: (done) => [{ topic: name.topic, payload: { ...done } }],
  });
  work.changes.push(counts);
}

/** One line about a rollup in the log: ids and a word, nothing of a record. */
export function logRollup(line: string, tenantId: string, rollupId: string, word: object): void {
  console.error(`${line} ${JSON.stringify({ tenantId, rollupId, ...word })}`);
}

/** Logs that a rollup became `failed`, with the code of the data error alone. */
export const logDataError = (tenantId: string, rollupId: string, error: unknown): void =>
  logRollup('totals.data_error', tenantId, rollupId, {
    code: String((error as { code?: unknown }).code),
  });

/** A batch of one rollup's work: what it did, the records it wrote, and where to go on (null: done). */
interface Batch<P> {
  counts: TotalsCounts;
  records: number;
  next: P | null;
  /** The next run would do this batch again: the work goes on, whatever the time. */
  held?: boolean;
}

/** The database refused a record's value while a batch of this rollup ran. */
class RollupDataError extends Error {
  readonly rollupId: string;
  constructor(rollupId: string, cause: unknown) {
    super('stored totals: a record holds a value the database refuses', { cause });
    this.rollupId = rollupId;
  }
}

/**
 * Works on the rollups `ids`, one after the other, until each is done or the time is up (false). One
 * change covers up to `TOTALS_CHANGE_BATCHES` batches, of one rollup or of many. What a change that
 * did not commit had done is done again, from the positions before it.
 */
async function inChanges<P>(
  work: TotalsWork,
  ids: readonly string[],
  states: readonly StoredRollup['state'][],
  batch: (tx: TenantWriteTx, rollup: StoredRollup, from: P | null) => Promise<Batch<P>>,
): Promise<boolean> {
  let todo = new Map<string, P | null>(ids.map((id) => [id, null]));
  let held = false;
  while (todo.size > 0) {
    if (work.expired() && !held) return false;
    const after = new Map(todo);
    try {
      await changeTotals(work, async (tx) => {
        const began = Date.now();
        const rollups = await storedRollups(tx, { ids: [...todo.keys()], states });
        // All of them changed their state since they were read: nothing to write here.
        if (rollups.length === 0) throw new TotalsBusy();
        const counts: TotalsCounts = {};
        let records = 0;
        let batches = 0;
        const full = () =>
          batches > 0 &&
          (records > (TOTALS_CHANGE_BATCHES - 1) * TOTALS_BATCH ||
            Date.now() - began >= TOTALS_CHANGE_MS ||
            work.expired());
        for (const id of todo.keys()) {
          const rollup = rollups.find((r) => r.id === id);
          if (!rollup) after.delete(id);
          while (rollup && after.has(id)) {
            if (full()) return counts;
            const done = await batch(tx, rollup, after.get(id) ?? null).catch((error: unknown) => {
              // Only applying records reads their values; a deletion does not.
              throw states !== OFF && isDataError(error) ? new RollupDataError(id, error) : error;
            });
            batches += 1;
            held = done.held === true;
            records += done.records;
            for (const [key, n] of Object.entries(done.counts))
              counts[key] = (counts[key] ?? 0) + n;
            if (done.next === null) after.delete(id);
            else after.set(id, done.next);
          }
        }
        return counts;
      });
      todo = after;
    } catch (error) {
      if (error instanceof RollupDataError) {
        const { rollupId, cause } = error;
        await changeTotals(work, async (tx) => ({
          failed: await setRollupState(tx, [rollupId], 'failed', 'data'),
        }));
        logDataError(work.ctx.tenantId, rollupId, cause);
      } else if (error instanceof TotalsMismatch) {
        const { rollupId } = error;
        await changeTotals(work, async (tx) => {
          // Switched off since that change was rolled back: a new rollup would undo it.
          const active = await storedRollups(tx, { ids: [rollupId], states: ACTIVE });
          if (active.length === 0) throw new TotalsBusy();
          const { disabled } = await rebuildRollups(tx, [rollupId], 'mismatch', work.schema);
          return { rebuilt: disabled };
        });
        logRollup('totals.mismatch', work.ctx.tenantId, rollupId, { kind: 'apply' });
      } else throw error;
      work.failed.add(error.rollupId);
      todo.delete(error.rollupId);
    }
  }
  return true;
}

/** Deletes the data of rollups that are switched off; false when the time is up before the end. */
export const purge = (work: TotalsWork, rollups: readonly StoredRollup[]): Promise<boolean> =>
  inChanges<true>(
    work,
    rollups.filter(holdsData).map((r) => r.id),
    OFF,
    async (tx, { id }) => {
      const { deleted, more } = await purgeBatch(tx, id);
      return { counts: { deleted }, records: TOTALS_BATCH, next: more ? true : null };
    },
  );

/** The time up to which a rollup is known to hold every change. */
const syncedAt = (r: StoredRollup) => (r.syncedAt ?? r.createdAt).getTime();

/** The run itself; `TotalsBusy` comes through. */
async function runPhases(
  work: TotalsWork,
  schemaOf: (tenantId: string) => Promise<SchemaView>,
): Promise<{ left: boolean; active: boolean }> {
  const { db, tenantId } = work.ctx;
  // A tenant that keeps no totals (any more) needs no schema.
  const stored = await db.read((tx) => storedRollups(tx));
  if (!stored.some(isActive)) return { left: !(await purge(work, stored)), active: false };
  const schema = await schemaOf(tenantId);
  work.schema = schema;
  const types = new Map(schema.types.map((t) => [t.id, t]));
  const typeOf = (r: StoredRollup) => types.get(r.typeId) as RecordTypeDef;
  // The pass is read after the rollups: against an older one a cursor that has moved on would look
  // like a new epoch.
  const look = () =>
    db.read(async (tx) => {
      const rollups = await storedRollups(tx);
      const active = rollups.filter(isActive);
      const pass = await readPass(tx);
      const distrusted = active.filter((r) => rebuildReasonOf(r, types.get(r.typeId), pass));
      const sound = active.filter((r) => !distrusted.includes(r));
      const pending: StoredRollup[] = [];
      for (const r of sound) if (await syncNeeded(tx, r)) pending.push(r);
      return { rollups, pass, distrusted, sound, pending };
    });

  let now = await look();
  if (now.distrusted.length > 0) {
    const ids = now.distrusted.map((r) => r.id);
    work.expired(); // This change is the one every run may make.
    await changeTotals(work, async (tx) => {
      const rollups = await storedRollups(tx, { ids, states: ACTIVE });
      const pass = await readPass(tx);
      let rebuilt = 0;
      for (const reason of ['epoch', 'horizon', 'config'] as const) {
        const of = rollups.filter((r) => rebuildReasonOf(r, types.get(r.typeId), pass) === reason);
        if (of.length === 0) continue;
        rebuilt += (
          await rebuildRollups(
            tx,
            of.map((r) => r.id),
            reason,
            schema,
          )
        ).disabled;
      }
      if (rebuilt === 0) throw new TotalsBusy();
      return { rebuilt };
    });
    now = await look();
  }

  const { pass } = now;
  // A position is stored as the number of a transaction. A run that ended inside the transaction it
  // began with would leave the next one where it was itself, for ever when a slice holds no more.
  const cursors = new Map(now.pending.map((r) => [r.id, r.cursorTxid]));
  const waiting = now.pending.sort((a, b) => syncedAt(a) - syncedAt(b)).map((r) => r.id);
  const synced = await inChanges<PassPosition>(work, waiting, ACTIVE, async (tx, r, from) => {
    const { applied, next } = await syncBatch(tx, r, typeOf(r), pass, from);
    return {
      counts: { applied, synced: next === null ? 1 : 0 },
      records: next === null ? applied : TOTALS_BATCH,
      next,
      held: next !== null && next.txid <= (cursors.get(r.id) ?? 0n),
    };
  });
  if (!synced) return { left: true, active: true };

  const unbuilt = now.sound
    .filter((r) => r.state === 'building' && !work.failed.has(r.id))
    .map((r) => r.id);
  const finished = await inChanges<true>(work, unbuilt, ['building'], async (tx, r) => {
    const { built, state } = await buildBatch(tx, r, typeOf(r));
    return {
      counts: { built, live: state === 'live' ? 1 : 0, disabled: state === 'disabled' ? 1 : 0 },
      records: built,
      next: state === 'building' ? true : null,
    };
  });
  if (!finished) return { left: true, active: true };

  // A build may have ended `disabled`, a rollup `failed`.
  const rollups = work.changes.length > 0 ? await db.read((tx) => storedRollups(tx)) : now.rollups;
  const purged = await purge(work, rollups);
  return { left: !purged || now.distrusted.length > 0, active: rollups.some(isActive) };
}

/** The handler of `totals.sync`. The event's payload is not read: the run is the tenant's. */
export async function syncTotals(
  ctx: JobContext,
  options: TotalsSyncOptions = {},
): Promise<JobResult> {
  const started = Date.now();
  const work = startWork(
    ctx,
    { action: TOTALS_SYNC_JOB, topic: TOTALS_SYNC_TOPIC },
    options.sliceMs,
  );
  const { left, active } = await runPhases(work, options.schemaOf ?? defaultSchemaOf).catch(
    (error: unknown) => {
      if (error instanceof TotalsBusy) return { left: true, active: true };
      throw error;
    },
  );
  const { tenantId } = ctx;
  await options.onRun?.({
    tenantId,
    changes: work.changes,
    left,
    active,
    ms: Date.now() - started,
  });
  if (ctx.event) return;
  if (left) return { again: { afterSeconds: 0, loop: true } };
  if (active) return { again: { afterSeconds: TOTALS_SYNC_SECONDS, loop: true } };
}

/** Defines `totals.sync` and its schedule, unless this process knows the job already. */
export function registerTotalsSyncJob(options: TotalsSyncOptions = {}): void {
  if (jobByName(TOTALS_SYNC_JOB)) return;
  const job = defineJob({
    name: TOTALS_SYNC_JOB,
    queue: 'bulk',
    feature: 'totals.rollups',
    handler: (ctx) => syncTotals(ctx, options),
  });
  defineSchedule({ name: TOTALS_SYNC_JOB, job, everySeconds: TOTALS_SYNC_EVERY_SECONDS });
}
