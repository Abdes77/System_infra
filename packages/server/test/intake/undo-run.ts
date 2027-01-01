// An undo run from its start to its end (TIMPS2S03; docs/design/part-40-core.md 5.6), slice by slice,
// stopped at a chosen commit, or with something happening in the middle of it, and what became of
// the ledger. It needs a tenant and its database and nothing of a workspace, so it works for the
// workspace of `undo-support.ts` and for a tenant of the restore suite.
//
// The undo is started with `startIntakeRun` and none of the refusals of `intake.undo.start`, which are
// the matter of `undo-start.test.ts`.
import { commitChange, registerPreCommitCheck, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext, JobResult } from '@erp/jobs';
import { startIntakeRun, UNDO_JOB } from '../../src/intake/store.ts';
import { type IntakeUndoOptions, runIntakeUndo } from '../../src/jobs/intake-undo.ts';
import type { LoadedRun } from './loaded-run.ts';
import { inChange, sql } from './support.ts';

/** Where an undo runs. */
export interface UndoPlace {
  tenantId: string;
  db: TenantDb;
}

// ---------- the undo ----------

/** Makes the run of an undo of `run`, as `startUndo` of `store.ts` does. */
export const startUndo = (
  ws: UndoPlace,
  run: Pick<LoadedRun, 'projectId'> & { runId?: string },
): Promise<string> =>
  inChange(ws, (tx) =>
    startIntakeRun(tx, {
      projectId: run.projectId,
      kind: 'undo',
      ...(run.runId === undefined ? {} : { undoesRunId: run.runId }),
    }),
  );

/** One slice of the undo, outside the queue; `context` is what the runner says of the attempt. */
export function slice(
  ws: UndoPlace,
  runId: string,
  options: IntakeUndoOptions = {},
  context: Partial<JobContext> = {},
): Promise<JobResult> {
  const id = newId();
  return runIntakeUndo(
    {
      job: UNDO_JOB,
      tenantId: ws.tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db: ws.db,
      actor: { userId: null, staffId: null, requestId: `job:${id}` },
      event: { id, topic: `job.${UNDO_JOB}`, payload: { runId }, createdAt: new Date() },
      idempotencyKey: `${UNDO_JOB}:${id}`,
      commit: (change) => commitChange(ws.db, change),
      ...context,
    },
    options,
  );
}
/** Slices until the run is over; how many. It must not have to wait for anything. */
export async function finish(
  ws: UndoPlace,
  runId: string,
  options: IntakeUndoOptions = {},
): Promise<number> {
  for (let n = 1; ; n++) {
    const result = await slice(ws, runId, options);
    if (!result) return n;
    if (result.again.afterSeconds !== 0) {
      throw new Error(`undo-run: the undo waits ${result.again.afterSeconds} s`);
    }
    if (n > 500) throw new Error('undo-run: the undo comes to no end');
  }
}
/** Starts an undo of `run` and brings it to its end. */
export async function undo(
  ws: UndoPlace,
  run: LoadedRun,
  options: IntakeUndoOptions = {},
): Promise<string> {
  const runId = await startUndo(ws, run);
  await finish(ws, runId, options);
  return runId;
}

/** A process that dies. */
export class Stopped extends Error {}
/** The commits of the undo of `ws`: its own and those of the record store. */
const isOfUndo = (action: string): boolean =>
  ['record.delete', 'record.update'].includes(action) || action.startsWith('intake.run.');

/**
 * Lets the `n`th commit of `fn` that belongs to an undo fail, as when the process dies right before
 * it; `on` counts the commits of one action alone. Answers how many there were, up to that one.
 */
export async function stopAt(
  n: number,
  fn: () => Promise<unknown>,
  on?: string,
): Promise<{ commits: number; stopped: boolean }> {
  let commits = 0;
  const off = registerPreCommitCheck(async ({ action }) => {
    if (on === undefined ? !isOfUndo(action) : action !== on) return;
    commits += 1;
    if (commits === n) throw new Stopped();
  });
  try {
    await fn();
    return { commits, stopped: false };
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    return { commits, stopped: true };
  } finally {
    off();
  }
}

/**
 * Runs `fn` with `then` happening once, inside the commit of `action` on `objectId`: in the delete
 * of a newer record, that is after the page was read and before the turn of an older one.
 */
export async function during<T>(
  at: { action: string; objectId?: string },
  then: () => Promise<unknown>,
  fn: () => Promise<T>,
): Promise<T> {
  let happened = false;
  const off = registerPreCommitCheck(async ({ action, object }) => {
    if (happened || action !== at.action) return;
    if (at.objectId !== undefined && object.id !== at.objectId) return;
    happened = true;
    await then();
  });
  try {
    const result = await fn();
    if (!happened) throw new Error(`undo-run: no commit of ${at.action}`);
    return result;
  } finally {
    off();
  }
}
// ---------- what became of it ----------

/** The ledger of a load: each row's state and the reason it was kept, in the order of the load. */
export const endsOf = async (ws: UndoPlace, loadId: string): Promise<string[]> =>
  (
    await sql<{ became: string }>(
      ws,
      `select state || coalesce(' ' || kept_reason, '') as became from tenant.intake_writes
        where tenant_id = $1::uuid and run_id = $2::uuid order by seq`,
      [loadId],
    )
  ).map((row) => row.became);
/** The undo ids of a load's rows, in the order of the load. */
export const undoIds = async (ws: UndoPlace, loadId: string): Promise<(string | null)[]> =>
  (
    await sql<{ id: string | null }>(
      ws,
      `select undo_command_id::text as id from tenant.intake_writes
        where tenant_id = $1::uuid and run_id = $2::uuid order by seq`,
      [loadId],
    )
  ).map((row) => row.id);
export const undoIdOf = async (ws: UndoPlace, recordId: string): Promise<string> => {
  const [row] = await sql<{ id: string }>(
    ws,
    `select undo_command_id::text as id from tenant.intake_writes
      where tenant_id = $1::uuid and record_id = $2::uuid`,
    [recordId],
  );
  if (!row?.id) throw new Error('undo-run: no undo id');
  return row.id;
};
/** The records the history says were deleted, in the order it happened; one twice stands twice. */
export const deletedOf = async (ws: UndoPlace, ids: string[]): Promise<string[]> =>
  (
    await sql<{ id: string }>(
      ws,
      `select record_id::text as id from tenant.record_versions
        where tenant_id = $1::uuid and record_id = any($2::uuid[]) and action = 'delete'
        order by at, version`,
      [ids],
    )
  ).map((row) => row.id);
/** The projects that hold a link of the record. */
export const linkedIn = async (ws: UndoPlace, recordId: string): Promise<string[]> =>
  (
    await sql<{ id: string }>(
      ws,
      `select project_id::text as id from tenant.intake_links
        where tenant_id = $1::uuid and record_id = $2::uuid order by project_id, source_key`,
      [recordId],
    )
  ).map((row) => row.id);

export interface UndoRun {
  state: string;
  error: string | null;
  undo: { removed: number; restored: number; kept: Record<string, number> } | null;
  cursor: { phase?: string; done?: number; total?: number };
  undoneBy: string | null;
}
export async function runRow(ws: UndoPlace, runId: string): Promise<UndoRun> {
  const [row] = await sql<UndoRun>(
    ws,
    `select state, error_code as error, counts->'undo' as undo, cursor,
            undone_by_run_id::text as "undoneBy"
       from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
  if (!row) throw new Error('undo-run: no such run');
  return row;
}
/** Moves the end of a run back, so that nothing of it can still be under way. */
export const endedLongAgo = (ws: UndoPlace, runId: string) =>
  sql(
    ws,
    `update tenant.intake_runs set finished_at = finished_at - interval '1 hour'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
/** The command log forgets every id, as its sweep does after 14 days. */
export const forgetCommands = (ws: UndoPlace) =>
  sql(ws, 'delete from tenant.command_log where tenant_id = $1::uuid');
