// The job `intake.load` (docs/design/part-40-core.md 4.5 and 5.4; autobuild/SPEC.md Q40.135 to
// Q40.139): writes the records of an import, one batch a turn, with the rights of the moment. Queued
// with `{ runId }`, and woken by the end of every import of the workspace; one that is no batch of a
// load ends the turn. The steps are `../intake/load.ts`, the rows are written by T06C's own job.
//
// A turn makes two commits: it settles the batch before, then it hands the next one over. They cannot
// be one, since a reference to the table before is resolved by what the first one wrote. A turn that is
// cut off between the two is run again, finds nothing to settle and goes on with the second.
//
// - How an import ended is read from its row, never from the topic that wakes the job.
// - Runs that ended before are settled first. When that changed anything the load is `outdated`: its
//   preview did not know those records.
// - The plan and the options are those the run keeps since its start; what the person may do is read
//   anew for every batch and every slice of the reading back.
// - A batch whose room rows of other imports may still take waits, a bounded number of times. The count
//   and the event that goes on are one commit, so a worker that stops loses neither, and that commit
//   moves the run, so the sweep leaves it alone. That event carries the number of its wait
//   (`{ runId, wait }`); once the cursor stands at another one it does nothing.
// - Every end goes through `finishLoad`, and is one commit with the report and the notice.
import { platformApi } from '@erp/db';
import type { IntakePlan } from '@erp/intake';
import { defineJob, type JobContext, type JobResult, jobByName, onEvent } from '@erp/jobs';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { type Batch, HandOverRefused, RoomTaken } from '../intake/hand-over.ts';
import { knownOf } from '../intake/known.ts';
import {
  atPlace,
  commitTurn,
  foundEarlier,
  isPast,
  isWritten,
  loadWith,
  nextBatch,
  nextWait,
  Overtaken,
  placeOf,
  rememberEarlier,
  waitEndedBy,
  waiting,
} from '../intake/load.ts';
import { endOfImport, finishLoad, LOAD_WAIT_SECONDS } from '../intake/load-end.ts';
import {
  closeLoad,
  loadNotice,
  VERIFY,
  type VerifyCursor,
  verifyCursorOf,
  verifySlice,
} from '../intake/report.ts';
import { hasEarlier, settleEarlier, settleImport } from '../intake/settle.ts';
import {
  endingOf,
  LOAD_JOB,
  moveRun,
  RUN_STATE_MAX_BYTES,
  type RunAtWork,
  type RunEnd,
  touch,
} from '../intake/store.ts';
import { SLICE_MS } from '../limits/bulk.ts';
import { recipientAccess } from '../notifications/recipient.ts';
import { type Again, moving, noteDropped, takeUp, workOnRun } from './intake-run.ts';

export interface IntakeLoadOptions {
  /** The clock of the slice and of the waits for room, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
  /** The work of one turn in milliseconds; default `SLICE_MS`. A batch is always whole (tests). */
  sliceMs?: number;
}

const failed = (code: string): RunEnd => ({ state: 'failed', code });
const LATER: Again = { again: { afterSeconds: LOAD_WAIT_SECONDS } };

/**
 * Ends the load once its rows are settled, or answers how long that has to wait: the counts, the end
 * and the notice in one commit. An end that was decided on before wins (`ENDING`), a cancel over all.
 */
async function endLoad(
  ctx: JobContext,
  at: RunAtWork,
  to: RunEnd,
  verified: VerifyCursor | null = verifyCursorOf(at.cursor),
): Promise<Again | undefined> {
  const answer = await finishLoad(ctx, at, to);
  if (answer !== 'end') return answer;
  const ids = { projectId: at.run.projectId, runId: at.run.id };
  await ctx.commit({
    ...moving(ctx, at.run, 'run.end', to),
    apply: async (tx) => {
      await touch(tx, ids.projectId);
      const [now] = await tx.query<{ cursor: RunAtWork['cursor'] }>(
        `select cursor from tenant.intake_runs
          where tenant_id = $1::uuid and id = $2::uuid for update`,
        [tx.tenantId, ids.runId],
      );
      await closeLoad(tx, ids, verified);
      const ended = await moveRun(tx, ids, (now && endingOf(now.cursor)) ?? to);
      await loadNotice(tx, ended);
      return ended;
    },
  });
}

/**
 * Whether the workspace has the CSV import now: without it T06C's job, which writes the rows, does not
 * run, and drops the event of an import that waits. The runner asks the same (`records.import` goes on
 * in every billing stage, so the features are those of the plan).
 */
export const importsOn = async ({ tenantId }: Pick<JobContext, 'tenantId'>): Promise<boolean> =>
  (await platformApi().tenant_runtime(tenantId))?.features.includes('records.csv') ?? false;

/** Settles the batch before. An answer ends the turn; null when the load goes on. */
async function settleBatch(
  ctx: JobContext,
  at: RunAtWork,
  importId: string,
): Promise<{ answer: JobResult } | null> {
  const ids = { projectId: at.run.projectId, runId: at.run.id };
  const settled = await settleImport(ctx.db, ctx.actor, ids.runId, importId, {
    knownOf: await knownOf(ctx, ids),
  });
  if (settled.done) {
    const end = endOfImport(settled);
    return end && { answer: await endLoad(ctx, at, end) };
  }
  // Ended from outside a moment ago, it may still write a row, and nothing tells when that is over.
  if (settled.status !== 'queued' && settled.status !== 'running') return { answer: LATER };
  // Its end wakes this job again, unless its own job does not run any more.
  if (await importsOn(ctx)) return { answer: undefined };
  return { answer: await endLoad(ctx, at, failed('imports_off')) };
}

/**
 * Waits until rows of other imports that may take the room of the next batch have their end. After the
 * last wait the load ends `stalled`, the code of a run that stood still, which a person starts anew: not
 * `quota_exceeded`, since the records that exist leave room, and the batch is not written either, since
 * the workspace could end above its limit. What was written stays, and a new import goes on from there.
 */
async function waitForRoom(ctx: JobContext, at: RunAtWork, now: number): Promise<JobResult> {
  // Those rows are not written then, nor would ours be.
  if (!(await importsOn(ctx))) return endLoad(ctx, at, failed('imports_off'));
  const wait = nextWait(at.cursor, waitEndedBy(ctx.event), now);
  if (wait === 'waits') return;
  return wait === 'over' ? endLoad(ctx, at, failed('stalled')) : commitTurn(ctx, at, waiting(wait));
}

/** Reads back what was written, for one slice, and ends the load once all of it is read. */
async function verify(
  ctx: JobContext,
  at: RunAtWork,
  plan: IntakePlan,
  options: IntakeLoadOptions,
): Promise<JobResult> {
  // Past the shared caches, as the batches were prepared.
  const owner = await recipientAccess(
    ctx.db,
    ctx.tenantId,
    at.project.ownerUserId,
    ctx.idempotencyKey,
    null,
    { roles: createRoleCache(), attributes: createAttributeCache() },
  );
  if (!owner) return endLoad(ctx, at, failed('no_access'));
  const { cursor, done } = await verifySlice(
    { db: ctx.db, access: owner.access },
    { runId: at.run.id, plan },
    verifyCursorOf(at.cursor),
    options,
  );
  if (done) return endLoad(ctx, at, { state: 'done' }, cursor);
  // The end of the load must still fit into the cursor beside it: better no sums than no end.
  if (Buffer.byteLength(JSON.stringify(cursor)) > RUN_STATE_MAX_BYTES / 2) {
    return endLoad(ctx, at, { state: 'done' }, null);
  }
  return commitTurn(ctx, at, { phase: 'verify', members: { [VERIFY]: cursor } });
}

/** One turn: see the top of this file. */
async function turn(
  ctx: JobContext,
  found: RunAtWork,
  options: IntakeLoadOptions,
): Promise<JobResult> {
  const { clock = Date.now, sliceMs = SLICE_MS } = options;
  const started = clock();
  if (isPast(found.cursor, waitEndedBy(ctx.event))) return;
  const at: RunAtWork = { ...found, run: await takeUp(ctx, found.run) };
  const { cursor, batchImportId } = at;

  if (batchImportId !== null) {
    const settled = await settleBatch(ctx, at, batchImportId);
    if (settled) return settled.answer;
  } else if (placeOf(cursor) === null) {
    // Kept before the first row gets its end: whoever settles them, a turn that is cut off or the
    // sweep, the next turn finds nothing left to settle and must not go on for that.
    const isKept = foundEarlier(cursor);
    const isBehind = isKept || (await hasEarlier(ctx.db, at.project.id));
    if (isBehind && !isKept) await rememberEarlier(ctx, at);
    const earlier = await settleEarlier(ctx.db, ctx.actor, at.project.id, { clock, sliceMs });
    if (earlier === 'wait') return LATER;
    if (isBehind || earlier === 'settled') return endLoad(ctx, at, failed('outdated'));
  }

  const writeWith = await ctx.db.read((tx) => loadWith(tx, at.run.id, cursor));
  if (batchImportId === null && isWritten(writeWith.plan, cursor)) {
    return verify(ctx, at, writeWith.plan, { clock, sliceMs });
  }
  let next: Awaited<ReturnType<typeof nextBatch>>;
  try {
    next = await nextBatch(ctx, at, writeWith, () => clock() - started >= sliceMs);
  } catch (error) {
    if (error instanceof HandOverRefused) return endLoad(ctx, at, failed(error.code));
    if (error instanceof RoomTaken) return waitForRoom(ctx, at, clock());
    throw error;
  }
  const lines: Batch['lines'] = next.batch?.lines ?? [];
  if (lines.length > 0 && !(await importsOn(ctx))) return endLoad(ctx, at, failed('imports_off'));
  return commitTurn(ctx, at, atPlace(writeWith.plan, next));
}

/** The handler of `intake.load { runId, wait? }`, and of the events that end an import; see the file header. */
export const runIntakeLoad = (
  ctx: JobContext,
  options: IntakeLoadOptions = {},
): Promise<JobResult> =>
  workOnRun(
    ctx,
    'load',
    async (at) => {
      try {
        return await turn(ctx, at, options);
      } catch (error) {
        // Looked at anew: the other turn may have been the last one this event brings about.
        if (error instanceof Overtaken) return { again: { afterSeconds: 0 } };
        throw error;
      }
    },
    { beforeEnd: async (at, to) => (await endLoad(ctx, at, to)) ?? 'end' },
  );

/** Defines `intake.load`, started by its own topic and by the end of an import, unless it is known. */
export function registerIntakeLoadJob(options: IntakeLoadOptions = {}): void {
  if (jobByName(LOAD_JOB)) return;
  const job = defineJob({
    name: LOAD_JOB,
    queue: 'bulk',
    // As the other jobs of a run: the first `intake.sweep` after the opening sends the event again.
    account: 'drops',
    dropped: noteDropped('load'),
    feature: 'intake.core',
    handler: (ctx) => runIntakeLoad(ctx, options),
  });
  onEvent('records.import.done', job);
  onEvent('records.import.fail', job);
  onEvent('records.import.cancel', job);
}
