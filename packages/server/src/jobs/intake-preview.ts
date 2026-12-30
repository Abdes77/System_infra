// The job `intake.preview` (docs/design/part-40-core.md 4.5 and 5.3; autobuild/SPEC.md Q40.133): says
// for every staged row what an import would do, with the rights of the project's owner. Queued with
// `{ runId }`. The phases and the judgement of a row are `../intake/preview.ts`; what the job shares
// with the other jobs of a run is `intake-run.ts`.
//
// - Runs that ended before are settled first: a record they wrote has no link yet and would be taken
//   for a new one. While an import of theirs may still write, the preview waits.
// - A page of rows and the cursor are one commit. From the first one on no earlier preview counts any
//   more, since the rows it judged are being cleared.
// - The plan is held against the person's rights at the start and in the last slice (`plan_refused`).
//   The last commit makes this the preview of the project only when plan, options and staging are
//   those it began with, else the run fails as `outdated`.
import { isDeepStrictEqual } from 'node:util';
import type { JsonObject, TenantWriteTx } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import type { MemberAccess } from '../context.ts';
import { commitInSlice } from '../intake/collect.ts';
import { checkPlan } from '../intake/plan.ts';
import {
  beginPreview,
  type PreviewCursor,
  previewCounts,
  previewCursorOf,
  previewStart,
  previewWork,
  stepOf,
} from '../intake/preview.ts';
import { settleEarlier } from '../intake/settle.ts';
import {
  change,
  type IntakeRun,
  moveRun,
  ownPlan,
  type PlanState,
  PREVIEW_JOB,
  type RunAtWork,
  type RunMove,
  runChanged,
  saveCursor,
  touch,
  touchStaging,
} from '../intake/store.ts';
import { targetsFor } from '../intake/targets.ts';
import { SLICE_MS } from '../limits/bulk.ts';
import { recipientAccess } from '../notifications/recipient.ts';
import { endRun, moving, noteDropped, takeUp, workOnRun } from './intake-run.ts';

/** How long a preview waits for the import of an earlier run. */
export const PREVIEW_WAIT_SECONDS = 10;
/** The most rows of a page while rows are cleared and get their keys. */
export const PREVIEW_PAGE_ROWS = 5_000;

export interface IntakePreviewOptions {
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
  /** The work of one run in milliseconds; default `SLICE_MS`. One page is always done (tests). */
  sliceMs?: number;
  /** The most rows of a page; default `PREVIEW_PAGE_ROWS` (tests). */
  pageRows?: number;
}

/** The slice before went on after all, though the runner had cut it off: this one read too early. */
class Overtaken extends Error {}

/** Locks project and run for a page; no earlier preview counts from here on. */
async function lockPage(tx: TenantWriteTx, run: IntakeRun, before: JsonObject): Promise<void> {
  await touchStaging(tx, run.projectId, run.id);
  const [now] = await tx.query<{ same: boolean }>(
    `select cursor = $3::jsonb as same from tenant.intake_runs
      where tenant_id = $1::uuid and id = $2::uuid for update`,
    [tx.tenantId, run.id, JSON.stringify(before)],
  );
  if (!now?.same) throw new Overtaken();
}

/** Commits one page with the cursor after it, and answers that. */
const commitPage = (
  ctx: JobContext,
  run: IntakeRun,
  before: JsonObject,
  page: (tx: TenantWriteTx) => Promise<PreviewCursor>,
): Promise<PreviewCursor> => {
  const at = { projectId: run.projectId, runId: run.id };
  return commitInSlice(ctx, {
    ...change(ctx.actor, 'run.page', 'run', run.id),
    authorize: async () => {},
    apply: async (tx) => {
      await lockPage(tx, run, before);
      const cursor = await page(tx);
      await saveCursor(tx, { ...at, cursor });
      await tx.query(
        `update tenant.intake_runs set phase = $3, plan_version = $4::int
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, run.id, cursor.phase, cursor.start.planVersion],
      );
      return cursor;
    },
    audit: ({ phase, table, after, round }) => ({ ...at, phase, table, after, round }),
    events: () => [runChanged(at.projectId, at.runId, 'running')],
  });
};

/** Whether the person may not import by this plan now. */
const isRefused = ({ plan, ready }: PlanState, access: MemberAccess): boolean =>
  checkPlan({ plan, objects: ready, targets: targetsFor(access) }).issues.some(
    ({ level }) => level === 'error',
  );

/** The last commit: the counts, the end of the run, and that it is the preview of the project. */
async function finish(
  ctx: JobContext,
  run: IntakeRun,
  state: PlanState,
  access: MemberAccess,
  cursor: PreviewCursor,
): Promise<void> {
  const at = { projectId: run.projectId, runId: run.id };
  const plan = state.plan ?? { version: 1, objects: [] };
  const refused = isRefused(state, access);
  const counts = await ctx.db.read((tx) => previewCounts(tx, at.projectId, plan, cursor));
  await ctx.commit({
    ...moving(ctx, run, 'run.end', { state: 'done' }),
    apply: async (tx) => {
      await touch(tx, at.projectId);
      const isOutdated = !isDeepStrictEqual(await previewStart(tx, at.projectId), cursor.start);
      let to: RunMove = { state: 'done' };
      if (refused) to = { state: 'failed', code: 'plan_refused' };
      if (isOutdated) to = { state: 'failed', code: 'outdated' };
      if (to.state === 'done') {
        const { total } = cursor;
        await saveCursor(tx, { ...at, cursor: { done: total, total } });
        await tx.query(
          `update tenant.intake_runs set counts = $3::jsonb
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, at.runId, JSON.stringify(counts)],
        );
      }
      // Somebody may have asked it to end: then it ends as `cancelled`.
      const ended = await moveRun(tx, at, to);
      if (ended.state === 'done') {
        await tx.query(
          `update tenant.intake_projects set preview_run_id = $3::uuid
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, at.projectId, at.runId],
        );
      }
      return ended;
    },
  });
}

async function slice(
  ctx: JobContext,
  { run: waiting, project, cursor: saved }: RunAtWork,
  options: IntakePreviewOptions,
): Promise<JobResult> {
  const { clock = Date.now, sliceMs = SLICE_MS, pageRows = PREVIEW_PAGE_ROWS } = options;
  const started = clock();
  const run = await takeUp(ctx, waiting);
  // Past the shared caches, as the hand-over reads them: what a person sees is what is written.
  const owner = await recipientAccess(
    ctx.db,
    ctx.tenantId,
    project.ownerUserId,
    ctx.idempotencyKey,
    null,
    { roles: createRoleCache(), attributes: createAttributeCache() },
  );
  if (!owner) return endRun(ctx, run, { state: 'failed', code: 'no_access' });
  const { access } = owner;

  let cursor = previewCursorOf(saved);
  if (cursor === null) {
    const settled = await settleEarlier(ctx.db, ctx.actor, project.id, { clock, sliceMs });
    if (settled === 'wait') return { again: { afterSeconds: PREVIEW_WAIT_SECONDS } };
  }
  const state = await ownPlan(ctx.db, project.ownerUserId, project.id);
  const { plan } = state;
  if (cursor === null) {
    if (plan === null || isRefused(state, access)) {
      return endRun(ctx, run, { state: 'failed', code: 'plan_refused' });
    }
    cursor = await commitPage(ctx, run, saved, (tx) => beginPreview(tx, project.id, plan));
  }
  // The place in the cursor is one in the plan it began with.
  const { start } = cursor;
  if (plan === null || state.project.planVersion !== start.planVersion) {
    return endRun(ctx, run, { state: 'failed', code: 'outdated' });
  }
  const work = await previewWork({
    db: ctx.db,
    projectId: project.id,
    plan,
    access,
    start,
    pageRows,
  });
  while (cursor.phase !== 'sum') {
    const step = await stepOf(work, cursor);
    cursor = await commitPage(ctx, run, cursor, step);
    if (clock() - started >= sliceMs || ctx.signal.aborted) return { again: { afterSeconds: 0 } };
  }
  return finish(ctx, run, state, access, cursor);
}

/** The handler of `intake.preview { runId }` (see the top of this file). */
export const runIntakePreview = (
  ctx: JobContext,
  options: IntakePreviewOptions = {},
): Promise<JobResult> =>
  workOnRun(ctx, 'preview', async (at) => {
    try {
      return await slice(ctx, at, options);
    } catch (error) {
      if (error instanceof Overtaken) return { again: { afterSeconds: 0 } };
      throw error;
    }
  });

/** Defines `intake.preview`, started by `job.intake.preview`, unless this process knows it. */
export function registerIntakePreviewJob(options: IntakePreviewOptions = {}): void {
  if (jobByName(PREVIEW_JOB)) return;
  defineJob({
    name: PREVIEW_JOB,
    queue: 'bulk',
    // As the other jobs of a run: the first `intake.sweep` after the opening sends the event again.
    account: 'drops',
    dropped: noteDropped('preview'),
    feature: 'intake.core',
    handler: (ctx) => runIntakePreview(ctx, options),
  });
}
