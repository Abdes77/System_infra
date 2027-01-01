// The steps of a load (docs/design/part-40-core.md 5.4, "One turn of `intake.load`"; autobuild/SPEC.md
// Q40.135, Q40.136): which batch comes next, and the commit that ends a turn of the load. The job that
// takes the turns is `../jobs/intake-load.ts`; how a load ends is `load-end.ts`.
//
// The cursor of a load holds, beside its mark (`LOAD_MARK`), its end (`ENDING`) and the reading back
// (`VERIFY`), where it stands (`PLACE`), how often it has waited for room (`WAITED`) and the numbers
// `done` and `total` of `RunView`. Saving
// replaces the whole cursor, so every turn hands on what it read and changes its own members only.
import type { Json, JsonObject, TenantReadTx, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { type IntakePlan, loadOrder, type PlanObject } from '@erp/intake';
import { type JobContext, jobEvent } from '@erp/jobs';
import { commitInSlice } from './collect.ts';
import { type Batch, type BatchRun, handOver, prepareBatch, type SkippedRow } from './hand-over.ts';
import { markOf } from './known.ts';
import { isAsSeen } from './room.ts';
import { addIssues, type RowPlace, setRefused } from './settle.ts';
import {
  change,
  endingOf,
  IntakeConflictError,
  LOAD_JOB,
  type RunAtWork,
  runChanged,
  saveCursor,
  touch,
} from './store.ts';

// ---------- where a load stands ----------

/** The table and pass by its number in `stepsOf`, and `Batch.after` within it. */
export type LoadPlace = { step: number; after: number };
const PLACE = 'place';
/** Null until the first turn has committed. */
export const placeOf = (cursor: JsonObject): LoadPlace | null =>
  (cursor[PLACE] as LoadPlace | undefined) ?? null;

/** The member that says that rows of an earlier run had no end yet when the load began. */
const EARLIER = 'earlier';
export const foundEarlier = (cursor: JsonObject): boolean => cursor[EARLIER] === true;

interface Step {
  object: PlanObject;
  pass: 1 | 2;
}
/** Every table in the order references need, then the tables that point at themselves once more. */
function stepsOf(plan: IntakePlan): Step[] {
  const { levels, later } = loadOrder(plan);
  const again = new Set(later.map(({ object }) => object));
  const of = (sources: Iterable<string>, pass: 1 | 2): Step[] =>
    [...sources].flatMap((source) =>
      plan.objects.flatMap((object) => (object.source === source ? [{ object, pass }] : [])),
    );
  return [...of(levels.flat(), 1), ...of(again, 2)];
}
/** Whether every row has been handed over, so that only the reading back is left. */
export const isWritten = (plan: IntakePlan, cursor: JsonObject): boolean =>
  (placeOf(cursor)?.step ?? 0) >= stepsOf(plan).length;

/** What a load writes with: its own copy of the plan, and the options as they were at its start. */
export type LoadWith = Pick<BatchRun, 'plan' | 'options'>;
export async function loadWith(
  tx: TenantReadTx,
  runId: string,
  cursor: JsonObject,
): Promise<LoadWith> {
  const [run] = await tx.query<{ plan: IntakePlan | null }>(
    'select plan from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
    [tx.tenantId, runId],
  );
  const mark = markOf(cursor);
  if (!run?.plan || !mark) throw new Error('load: a run without its plan or its mark');
  return { plan: run.plan, options: mark.options };
}

// ---------- the next batch ----------

export interface NextBatch {
  place: LoadPlace;
  /** Null when no row was found: the load goes on at `place`. */
  batch: Batch | null;
}

/**
 * The next batch, and where the load stands after it. A table is left only once `prepareBatch` finds
 * nothing more there, so every row of the tables before has its `result`. Nothing is written. Looks on
 * until `isOver`, at one table at least. Throws `HandOverRefused` and `RoomTaken`.
 */
export async function nextBatch(
  ctx: JobContext,
  { run, cursor }: Pick<RunAtWork, 'run' | 'cursor'>,
  { plan, options }: LoadWith,
  isOver: () => boolean,
): Promise<NextBatch> {
  const ids = { projectId: run.projectId, runId: run.id };
  const steps = stepsOf(plan);
  let { step, after } = placeOf(cursor) ?? { step: 0, after: 0 };
  for (let at = steps[step]; at; at = steps[step]) {
    const batch = await prepareBatch(ctx, { ...ids, plan, options, after }, at.object, at.pass);
    if (batch) return { place: { step, after: batch.after }, batch };
    step += 1;
    after = 0;
    if (isOver()) break;
  }
  return { place: { step, after }, batch: null };
}

// ---------- waiting for room ----------

/** How long a load waits for rows of other imports that may take the room of its next batch. */
export const ROOM_WAIT_SECONDS = 30;
/**
 * How often in a row, 20 minutes in all: time for several imports of 5,000 rows, the most one has unless
 * a plan says otherwise.
 */
export const ROOM_WAITS_MAX = 40;

/**
 * How often the next batch has waited, and when it last began to, in milliseconds. `named`: the event
 * that ends the wait carries `times` as `wait`; a wait from before events did has it not.
 */
export type Waited = { times: number; at: number; named?: true };
/** The member that holds it. Every commit but that of a wait leaves it out: the load went on. */
const WAITED = 'waited';
const waitedOf = (cursor: JsonObject): Waited | null =>
  (cursor[WAITED] as Waited | undefined) ?? null;

/** The number of the wait an event ends; null for every other event of a load. */
export function waitEndedBy(event: JobContext['event']): number | null {
  const payload: Json | undefined = event?.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  return typeof payload.wait === 'number' ? payload.wait : null;
}

/**
 * Whether the wait an event ends is over already: whatever ended it has queued what goes on, so a turn
 * of this event would be a second one beside that.
 */
export const isPast = (cursor: JsonObject, wait: number | null): boolean =>
  wait !== null && waitedOf(cursor)?.times !== wait;

/**
 * The next wait of a load whose batch has no room yet; `over` after the last one. `wait` is the number
 * the event of this turn carries: it ends that wait whatever the clocks say, for the event was due by
 * the database's and `now` is the worker's. `waits`: an event without a number came before the time, and
 * the one that ends the wait is queued. Once the time is there it goes on too, since the sweep asks with
 * such an event when the other was dropped; of a wait that is not `named` after half the time, because
 * then the clocks are all there is.
 */
export function nextWait(
  cursor: JsonObject,
  wait: number | null,
  now: number,
): Waited | 'waits' | 'over' {
  const last = waitedOf(cursor);
  if (last === null) return { times: 1, at: now, named: true };
  const least = ROOM_WAIT_SECONDS * 1000 * (last.named ? 1 : 0.5);
  if (wait !== last.times && Math.abs(now - last.at) < least) return 'waits';
  if (last.times >= ROOM_WAITS_MAX) return 'over';
  return { times: last.times + 1, at: now, named: true };
}

/** The turn of a load that waits: nothing but that, and the event that ends the wait. */
export const waiting = (waited: Waited): Turn => ({
  ...{ phase: 'write', members: { [WAITED]: waited } },
  goesOn: { at: new Date(waited.at + ROOM_WAIT_SECONDS * 1000), wait: waited.times },
});

// ---------- the commit of a turn ----------

/** The load is not as this turn read it: another turn went on, or somebody asked it to end. */
export class Overtaken extends Error {
  constructor() {
    super('intake.load: the load moved on without this turn');
    this.name = 'Overtaken';
  }
}

/**
 * Locks project and run, and throws `Overtaken` unless the batch and the cursor are those the turn
 * read. The cursor holds the end that was decided (`ENDING`): from then on nothing is handed over, also
 * by a turn that read it there.
 */
async function lockAsRead(
  tx: TenantWriteTx,
  { run, cursor, batchImportId }: RunAtWork,
): Promise<void> {
  await touch(tx, run.projectId);
  const [now] = await tx.query<{ same: boolean }>(
    `select cursor = $3::jsonb and batch_import_id is not distinct from $4::uuid
              and not cancel_requested as same
       from tenant.intake_runs
      where tenant_id = $1::uuid and id = $2::uuid and state in ('queued', 'running') for update`,
    [tx.tenantId, run.id, JSON.stringify(cursor), batchImportId],
  );
  if (!now) throw new IntakeConflictError('run_ended');
  if (!now.same || endingOf(cursor) !== null) throw new Overtaken();
}

/** Keeps in the cursor that rows of an earlier run have to be settled, before any of them is. */
export async function rememberEarlier(ctx: JobContext, at: RunAtWork): Promise<void> {
  const ids = { projectId: at.run.projectId, runId: at.run.id };
  await commitInSlice(ctx, {
    ...change(ctx.actor, 'run.earlier', 'run', ids.runId),
    authorize: async () => {},
    apply: async (tx) => {
      await lockAsRead(tx, at);
      await saveCursor(tx, { ...ids, cursor: { ...at.cursor, [EARLIER]: true } });
    },
    audit: () => ids,
    events: () => [runChanged(ids.projectId, ids.runId, 'running')],
  });
}

/** How many rows the load has to write, and how many of its last batch have their end. */
async function progressOf(
  tx: TenantWriteTx,
  { run, cursor, batchImportId }: RunAtWork,
): Promise<{ done: number; total: number }> {
  const { done, total } = cursor;
  if (typeof done !== 'number' || typeof total !== 'number') {
    const [due] = await tx.query<{ n: number }>(
      `select count(*)::int as n from tenant.intake_rows
        where tenant_id = $1::uuid and project_id = $2::uuid and outcome in ('create', 'update')`,
      [tx.tenantId, run.projectId],
    );
    return { done: 0, total: due?.n ?? 0 };
  }
  if (batchImportId === null) return { done, total };
  const [ended] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.intake_writes
      where tenant_id = $1::uuid and run_id = $2::uuid and import_id = $3::uuid and pass = 1
        and state in ('written', 'refused')`,
    [tx.tenantId, run.id, batchImportId],
  );
  return { done: done + (ended?.n ?? 0), total };
}

/** Ends the rows a batch leaves out, and keeps what else of its rows was lost only now. */
async function settleSkipped(
  tx: TenantWriteTx,
  projectId: string,
  { object, pass, rows, skipped }: Batch,
): Promise<void> {
  const placeIn = (row: Pick<SkippedRow, 'rowNo' | 'sourceKey' | 'commandId'>): RowPlace => ({
    ...{ pass, action: null, objectNo: object.objectNo, sourceObject: object.source },
    ...{ rowNo: row.rowNo, sourceKey: row.sourceKey, commandId: row.commandId ?? newId() },
  });
  await setRefused(
    tx,
    projectId,
    skipped.map((row) => ({ row: placeIn(row), reason: row.reason, issues: row.issues })),
  );
  await addIssues(
    tx,
    projectId,
    rows.map((row) => ({ row: placeIn(row), issues: row.issues })),
  );
}

/** What a turn leaves: the batch it hands over, or what it changed of the cursor. */
export type Turn = {
  phase: 'write' | 'verify';
  members: JsonObject;
  batch?: Batch | null;
  /** When a load without lines goes on, and the wait that ends then; at once when it is left out. */
  goesOn?: { at: Date; wait: number };
};
export function atPlace(plan: IntakePlan, { place, batch }: NextBatch): Turn {
  const members = { [PLACE]: place };
  return { phase: isWritten(plan, members) ? 'verify' : 'write', batch, members };
}

/**
 * The last commit of a turn of a load that goes on: the rows the batch leaves out get their end, its
 * lines go to T06C, whose end wakes the load, and the cursor moves. Without lines the load's own event
 * is queued in the same commit. Throws `Overtaken`, nothing written, when the load moved meanwhile, or
 * when another import took of the room that was counted for the new records of the batch.
 */
export async function commitTurn(
  ctx: JobContext,
  at: RunAtWork,
  { phase, members, batch, goesOn }: Turn,
): Promise<void> {
  const ids = { projectId: at.run.projectId, runId: at.run.id };
  const { [WAITED]: _, ...before } = at.cursor;
  await ctx.commit({
    ...change(ctx.actor, 'run.batch', 'run', ids.runId),
    authorize: async () => {},
    apply: async (tx) => {
      await lockAsRead(tx, at);
      const { done, total } = await progressOf(tx, at);
      if (batch && !(await isAsSeen(tx, batch.imports))) throw new Overtaken();
      if (batch) await settleSkipped(tx, ids.projectId, batch);
      const importId = batch?.lines.length ? (await handOver(tx, ids, batch)).importId : null;
      const skipped = batch?.skipped.length ?? 0;
      const numbers = { done: done + (batch?.pass === 1 ? skipped : 0), total };
      // Also answers the sweep that asked whether the load still moves (`asked_at`).
      await saveCursor(tx, { ...ids, cursor: { ...before, ...members, ...numbers } });
      await tx.query(
        `update tenant.intake_runs set batch_import_id = $3::uuid, phase = $4
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, ids.runId, importId, phase],
      );
      return { importId, skipped };
    },
    audit: ({ importId, skipped }) => ({
      ...{ ...ids, phase, skipped, rows: batch?.lines.length ?? 0 },
      ...(importId === null ? {} : { importId }),
    }),
    events: ({ importId }) => [
      runChanged(ids.projectId, ids.runId, 'running'),
      ...(importId === null
        ? [
            goesOn
              ? jobEvent(LOAD_JOB, { runId: ids.runId, wait: goesOn.wait }, { runAt: goesOn.at })
              : jobEvent(LOAD_JOB, { runId: ids.runId }),
          ]
        : []),
    ],
  });
}
