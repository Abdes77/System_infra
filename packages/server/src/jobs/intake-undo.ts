// The job `intake.undo` (docs/design/part-40-core.md sections 4.5 and 5.6; autobuild/SPEC.md
// Q40.162, Q40.165): takes back what a load wrote, one slice a run, as the project's owner with the
// rights of the moment. Started with `{ runId }`, the undo. What a slice does is `../intake/undo.ts`;
// what it shares with the other jobs of a run is `intake-run.ts`.
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { type RunAtWork, UNDO_JOB } from '../intake/store.ts';
import {
  closeUndo,
  loadBehind,
  RowsLeft,
  startOver,
  type UndoSlice,
  undoSlice,
  undoStep,
} from '../intake/undo.ts';
import { SLICE_MS } from '../limits/bulk.ts';
import type { Recipient } from '../notifications/recipient.ts';
import { endRun, moving, noteDropped, takeUp, workOnRun } from './intake-run.ts';

export interface IntakeUndoOptions {
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
  /** The work of one run in milliseconds; default `SLICE_MS` (tests). */
  sliceMs?: number;
}

/** The next slice comes after whatever was queued meanwhile. */
const AGAIN: JobResult = { again: { afterSeconds: 0 } };

/**
 * Ends the run as `done`, or as `cancelled` when somebody asked for that: then the load is not
 * undone, and the undo can be started again.
 */
async function finish(ctx: JobContext, { run }: RunAtWork, s: UndoSlice): Promise<JobResult> {
  const move = moving(ctx, run, 'run.end', { state: 'done' });
  try {
    await ctx.commit({
      ...move,
      apply: async (tx) => {
        const ended = await move.apply(tx);
        if (ended.state !== 'done') return ended;
        return { ...ended, counts: { ...ended.counts, undo: await closeUndo(tx, s) } };
      },
      audit: (ended) => ({
        ...(move.audit(ended) as object),
        undoesRunId: s.loadId,
        ...ended.counts.undo,
      }),
    });
  } catch (error) {
    if (!(error instanceof RowsLeft)) throw error;
    await startOver(s);
    return AGAIN;
  }
}

async function slice(
  ctx: JobContext,
  at: RunAtWork,
  owner: Recipient,
  { clock = Date.now, sliceMs = SLICE_MS }: IntakeUndoOptions,
): Promise<JobResult> {
  const started = clock();
  const loadId = await loadBehind(ctx.db, at);
  if (loadId === null) return endRun(ctx, at.run, { state: 'failed', code: 'nothing_to_undo' });
  await takeUp(ctx, at.run);
  const timeLeft = () => sliceMs - (clock() - started);
  const s = undoSlice(ctx, at, loadId, owner.access, timeLeft);
  for (;;) {
    const step = await undoStep(s);
    if (step === 'over') return finish(ctx, at, s);
    if (step !== 'on') {
      if ('failed' in step) return endRun(ctx, at.run, { state: 'failed', code: step.failed });
      return { again: { afterSeconds: step.again } };
    }
    if (timeLeft() <= 0) return AGAIN;
  }
}

/** The handler of `intake.undo { runId }` (see the top of this file). */
export const runIntakeUndo = (
  ctx: JobContext,
  options: IntakeUndoOptions = {},
): Promise<JobResult> =>
  workOnRun(ctx, 'undo', (at, owner) => slice(ctx, at, owner, options), {
    roles: createRoleCache(),
    attributes: createAttributeCache(),
  });

/** Defines `intake.undo`, started by `job.intake.undo`, unless this process knows it. */
export function registerIntakeUndoJob(options: IntakeUndoOptions = {}): void {
  if (jobByName(UNDO_JOB)) return;
  defineJob({
    name: UNDO_JOB,
    queue: 'bulk',
    // For an account that is not open the event is recorded done and the run stays as it is: the
    // first `intake.sweep` after the opening sends it again. A slice under way asks for itself.
    account: 'drops',
    dropped: noteDropped('undo'),
    feature: 'intake.core',
    handler: (ctx) => runIntakeUndo(ctx, options),
  });
}
