// How a load ends (docs/design/part-40-core.md 5.4, "One end for every run"; autobuild/SPEC.md Q40.136,
// Q40.138): however it comes to that, its import is over first, then every row it handed over is
// settled, and only then the run ends. A run that ended earlier would leave records without a link:
// the next preview would create them a second time.
//
//   workOnRun(ctx, 'load', work, { beforeEnd: (at, to) => finishLoad(ctx, at, to) })
//   const end = endOfImport(await settleImport(...));   the job's own ends go the same way:
//   if (end) { const answer = await finishLoad(ctx, at, end); ... }
//
// The end that was decided on stands in the cursor (`ENDING`) from the first turn on, in the commit
// that cancels the import. So a wait changes nothing of it: the import this file cancelled does not
// make the run `cancelled`, a person who came back does not make it go on.
import type { JobContext } from '@erp/jobs';
import { cancelImport } from '../imports/start.ts';
import { commitInSlice } from './collect.ts';
import { knownOf } from './known.ts';
import { type ImportSettled, settleRun } from './settle.ts';
import {
  change,
  ENDING,
  endingOf,
  IntakeConflictError,
  type RunAtWork,
  type RunEnd,
  runAtWork,
  runChanged,
  saveCursor,
  touch,
} from './store.ts';

/** How long a load waits for the rows an import it cancelled may still write. */
export const LOAD_WAIT_SECONDS = 10;

/** The codes of an import a load ends with as they are. */
const IMPORT_CODES: ReadonlySet<string | null> = new Set([
  'no_access',
  'forbidden',
  'not_found',
  'expired',
  'restored',
  'rows_missing',
]);

/**
 * How a load ends whose import ended like this (`settleImport`), or null when it goes on: after one
 * that is `done`, and after one that is gone, whose rows are open again. An import that failed for
 * another reason, or without one, is `import_failed`.
 */
export function endOfImport({
  status,
  code,
}: Pick<ImportSettled, 'status' | 'code'>): RunEnd | null {
  if (status === 'cancelled') return { state: 'cancelled' };
  if (status !== 'failed') return null;
  return {
    state: 'failed',
    code: code !== null && IMPORT_CODES.has(code) ? code : 'import_failed',
  };
}

/** Whether the import of the run is queued or running. */
async function isImporting({ db }: JobContext, importId: string | null): Promise<boolean> {
  if (importId === null) return false;
  const rows = await db.read((tx) =>
    tx.query(
      `select 1 from tenant.imports where tenant_id = $1::uuid and id = $2::uuid
          and status in ('queued', 'running')`,
      [tx.tenantId, importId],
    ),
  );
  return rows.length > 0;
}

/** Keeps the end in the cursor, unless one stands there, and cancels the import at work. */
async function stop(ctx: JobContext, run: { projectId: string; runId: string }, to: RunEnd) {
  await commitInSlice(ctx, {
    ...change(ctx.actor, 'run.stop', 'run', run.runId),
    authorize: async () => {},
    apply: async (tx) => {
      await touch(tx, run.projectId);
      const [now] = await tx.query<{
        state: 'queued' | 'running';
        cursor: RunAtWork['cursor'];
        importId: string | null;
      }>(
        `select state, cursor, batch_import_id::text as "importId" from tenant.intake_runs
          where tenant_id = $1::uuid and id = $2::uuid and project_id = $3::uuid
            and state in ('queued', 'running') for update`,
        [tx.tenantId, run.runId, run.projectId],
      );
      if (!now) throw new IntakeConflictError('run_ended');
      const { state, cursor, importId } = now;
      if (to.state !== 'done' && endingOf(cursor) === null) {
        await saveCursor(tx, { ...run, cursor: { ...cursor, [ENDING]: { ...to } } });
      }
      return {
        state,
        importId,
        cancelled: importId !== null && (await cancelImport(tx, importId)),
      };
    },
    audit: ({ importId, cancelled }) => ({ ...run, ...(cancelled ? { importId } : {}) }),
    events: ({ state }) => [runChanged(run.projectId, run.runId, state)],
  });
}

/**
 * What a load does before it ends as `to`; `end` once every row has its end. An import at work is
 * cancelled, which sends no event, and may write for some seconds after: until then, and while there
 * is more to settle than one slice does, the answer is `again`, and the caller comes back.
 *
 * Whoever ends the run afterwards takes the end that stands in its cursor, as `workOnRun` does. A
 * run that is over meanwhile is `run_ended`.
 */
export async function finishLoad(
  ctx: JobContext,
  at: RunAtWork,
  to: RunEnd,
): Promise<'end' | { again: { afterSeconds: number } }> {
  const run = { projectId: at.run.projectId, runId: at.run.id };
  // As it is now: the turn that calls this may have handed over or decided since it read the run.
  const now = await runAtWork(ctx.db, run.runId, 'load');
  if (!now) throw new IntakeConflictError('run_ended');
  const undecided = to.state !== 'done' && endingOf(now.cursor) === null;
  if (undecided || (await isImporting(ctx, now.batchImportId))) await stop(ctx, run, to);
  const settled = await settleRun(ctx.db, ctx.actor, run.runId, {
    knownOf: await knownOf(ctx, run),
  });
  if (settled.done) return 'end';
  const goesOn = settled.written + settled.refused > 0;
  return { again: { afterSeconds: goesOn ? 0 : LOAD_WAIT_SECONDS } };
}
