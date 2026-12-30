// The job `intake.propose` (docs/design/part-40-core.md 4.5 and 5.2; autobuild/SPEC.md Q40.108;
// autobuild/CORRECTIONS.md, line 6): the rules propose a plan for every table of the project that can
// be imported. Queued by `intake.plan.propose` and `intake.runs.cancel` with `{ runId }`. What it
// shares with the other jobs of a run is `intake-run.ts`.
//
// - A small input is one slice with one call. A wider one is typed table by table, as many as fit a
//   slice, and then one last slice calls the rules for all tables together (`../intake/propose.ts`).
//   Between two slices stand only the names of tables with their types (`progress`) and how many
//   tables were looked at (`cursor`).
// - In the last call a profile of a pinned template that knows the tables goes before the rules
//   (`../intake/template-profiles.ts`). Profiles are asked there and nowhere else.
// - Plan, open questions and the end of the run are one commit. Before it nothing of the project
//   changes, so a run that fails, is cancelled or cut off leaves the earlier plan as it was.
// - A last call that may pass the runner's limit is not begun: the run fails as `too_wide`.
// - Entries, events and errors hold ids, numbers and codes: no name of a table, header or label.
import type { Json } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { commitInSlice } from '../intake/collect.ts';
import { checkPlan } from '../intake/plan.ts';
import {
  CALL_WORK_MAX,
  type FoundTypes,
  isPlanFull,
  type ProfiledTable,
  type ProposeRules,
  proposeLast,
  rankWork,
  rowsToRead,
  rulesOf,
  typeAlone,
  usableTypes,
} from '../intake/propose.ts';
import {
  IntakeConflictError,
  type IntakeRun,
  moveRun,
  PROPOSE_JOB,
  type ReadyTable,
  type RunAtWork,
  readTable,
  readySizes,
  saveCursor,
  savePlan,
  saveProgress,
} from '../intake/store.ts';
import { targetsFor } from '../intake/targets.ts';
import { profilesFor } from '../intake/template-profiles.ts';
import type { Recipient } from '../notifications/recipient.ts';
import { endRun, moving, noteDropped, takeUp, workOnRun } from './intake-run.ts';

/** How long a slice types tables, in milliseconds; it ends sooner when it did a call's work. */
export const PROPOSE_SLICE_MS = 10_000;

export interface IntakeProposeOptions {
  /** The clock the slice is measured with, in milliseconds; default `Date.now` (tests). */
  clock?: () => number;
  /** The work of one run in milliseconds; default `PROPOSE_SLICE_MS` (tests). */
  sliceMs?: number;
  /** The most work of one call; default `CALL_WORK_MAX` (tests). */
  maxWork?: number;
}

/** Types tables from number `from` on until the slice is over, and saves what it found. */
async function typeTables(
  ctx: JobContext,
  { run }: RunAtWork,
  tables: readonly ReadyTable[],
  rules: ProposeRules,
  before: { from: number; types: FoundTypes },
  { clock = Date.now, sliceMs = PROPOSE_SLICE_MS }: IntakeProposeOptions,
): Promise<JobResult> {
  const started = clock();
  const found = new Map(Object.entries(before.types));
  const workOf = (table?: ReadyTable) => (table ? rankWork([table], {}, rules.perHeader) : 0);
  let next = before.from;
  let work = 0;
  do {
    work += workOf(tables[next]);
    const { objectNo, key } = tables[next] as ReadyTable;
    const table = await readTable(ctx.db, run.projectId, objectNo, 0);
    const type = table ? typeAlone(table, rules) : undefined;
    if (type !== undefined) found.set(key, type);
    next++;
  } while (
    next < tables.length &&
    !isPlanFull(Object.fromEntries(found)) &&
    work + workOf(tables[next]) <= CALL_WORK_MAX &&
    clock() - started < sliceMs &&
    !ctx.signal.aborted
  );
  const at = { projectId: run.projectId, runId: run.id };
  await commitInSlice(ctx, {
    ...moving(ctx, run, 'run.progress', { state: 'running' }),
    apply: async (tx) => {
      await saveProgress(tx, { ...at, progress: { types: Object.fromEntries(found) } });
      await saveCursor(tx, { ...at, cursor: { done: next, total: tables.length } });
      return moveRun(tx, at, { state: 'running' });
    },
  });
  return { again: { afterSeconds: 0 } };
}

/** Ends the run: its tables are more than one call may hold. */
const refuseWide = (
  ctx: JobContext,
  run: IntakeRun,
  tables: readonly ReadyTable[],
  { targets }: ProposeRules,
): Promise<void> =>
  endRun(ctx, run, {
    state: 'failed',
    code: 'too_wide',
    tooWide: {
      tables: tables.length,
      headers: tables.reduce((sum, { headers }) => sum + headers, 0),
      targetFields: targets.reduce((sum, { fields }) => sum + fields.length, 0),
    },
  });

/** The one call for all tables, by a profile or the rules, and the end of the run with its plan. */
async function propose(
  ctx: JobContext,
  { run, project }: RunAtWork,
  tables: readonly ReadyTable[],
  rules: ProposeRules,
  types: FoundTypes,
  maxWork: number,
): Promise<JobResult> {
  const profiles = await profilesFor(ctx.tenantId, project);
  // Only now is it known how many tables have no type, and those cost most of the time. A profile may
  // know them: that is told by their columns.
  if (profiles.length === 0 && rankWork(tables, types, rules.perHeader) > maxWork) {
    return refuseWide(ctx, run, tables, rules);
  }
  const rows = rowsToRead(tables);
  const read: ProfiledTable[] = [];
  for (const [i, { objectNo }] of tables.entries()) {
    const table = await readTable(ctx.db, project.id, objectNo, rows[i] ?? 0);
    // Out of date since the slice began, as the erasure of a person makes every table: the next slice
    // looks at what is left. A plan without it must not take the place of the earlier one.
    if (!table) return { again: { afterSeconds: 0 } };
    read.push(table);
  }
  const proposal = proposeLast(read, rules, types, { profiles, maxWork });
  if (!proposal) return refuseWide(ctx, run, tables, rules);
  const { plan, open } = proposal;
  const { issues } = checkPlan({
    plan,
    objects: read.map(({ table: { name, columns } }) => ({ key: name, columns })),
    targets: rules.targets,
  });
  if (issues.some(({ level }) => level === 'error')) {
    return endRun(ctx, run, { state: 'failed', code: 'invalid_plan' });
  }
  // No table asked about yet, in the form the model's side reads (`ToAsk`); `[]` means done.
  const toAsk: Json[] =
    open.length === 0 ? [] : read.map(({ table }) => ({ table: table.name, from: 0, type: true }));
  try {
    await savePlan(ctx.db, ctx.actor, {
      projectId: project.id,
      expectedVersion: project.planVersion,
      plan,
      open,
      toAsk,
      ends: { runId: run.id, commit: (change) => ctx.commit(change) },
    });
  } catch (error) {
    if (!(error instanceof IntakeConflictError) || error.reason !== 'run_cancelled') throw error;
    await endRun(ctx, run, { state: 'cancelled' });
  }
}

/** One slice of the run: some tables typed, or the last call. */
async function slice(
  ctx: JobContext,
  at: RunAtWork,
  { access }: Recipient,
  options: IntakeProposeOptions,
): Promise<JobResult> {
  const { project, progress, cursor } = at;
  const maxWork = options.maxWork ?? CALL_WORK_MAX;
  const tables = await readySizes(ctx.db, project.id);
  if (tables.length === 0) {
    return endRun(ctx, at.run, { state: 'failed', code: 'nothing_staged' });
  }
  const targets = targetsFor(access);
  const rules = rulesOf(targets, access.config, project.options);
  const run = await takeUp(ctx, at.run);

  const types = usableTypes(tables, (progress.types ?? {}) as Record<string, string>, targets);
  if (rankWork(tables, {}, rules.perHeader) > maxWork) {
    const from = Number(cursor.done ?? 0);
    if (from < tables.length && !isPlanFull(types)) {
      return typeTables(ctx, { ...at, run }, tables, rules, { from, types }, options);
    }
  }
  return propose(ctx, { ...at, run }, tables, rules, types, maxWork);
}

/** The handler of `intake.propose { runId }` (see the top of this file). */
export const runIntakePropose = (
  ctx: JobContext,
  options: IntakeProposeOptions = {},
): Promise<JobResult> => workOnRun(ctx, 'propose', (at, owner) => slice(ctx, at, owner, options));

/** Defines `intake.propose`, started by `job.intake.propose`, unless this process knows it. */
export function registerIntakeProposeJob(options: IntakeProposeOptions = {}): void {
  if (jobByName(PROPOSE_JOB)) return;
  defineJob({
    name: PROPOSE_JOB,
    queue: 'bulk',
    // For an account that is not open the event is recorded done and the run stays as it is: the
    // first `intake.sweep` after the opening sends it again. A slice under way asks for itself.
    account: 'drops',
    dropped: noteDropped('propose'),
    feature: 'intake.core',
    handler: (ctx) => runIntakePropose(ctx, options),
  });
}
