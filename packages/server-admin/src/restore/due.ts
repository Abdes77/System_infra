// What the staff procedures of a restore leave over because a request opens no tenant database (track
// T12H): the entry a run begins with in its tenant's log, and the rest of a cancel. The pass of the staff tasks
// (`../staff-tasks/asked.ts`) does them here, for the databases this host reaches, each step under the lease or the
// mark the engine gives it (`enterRun`, `endCancel`). The run itself is the staff job's, whose event goes with
// the entry.
import { authDb, TenantMovingError, TenantReachOffError } from '@erp/db';
import { newId } from '@erp/db/id';
import { type ReachOf, unreachedOf } from '../fleet/unreached.ts';
import { CANCEL_DUE_SQL, ENTRY_DUE_SQL, endCancel, enterRun } from './engine.ts';
import { RestoreError } from './errors.ts';
import type { RestoreSource } from './source.ts';

/** How many steps one pass takes at most. */
const STEPS = 50;
/** A step is not begun with less than this left. */
const STEP_MS = 2_000;

export interface DueStepsOptions {
  /** Milliseconds this pass may still use. */
  left(): number;
  /** The source of the snapshots a cancelled run has open. */
  source: RestoreSource;
  /** Told each database whose steps are left to another host. */
  leftOut(databaseId: string): void;
  /** Told what failed and was no refusal of a request. */
  failed(error: unknown, runId: string): void;
  reachOf?: ReachOf | undefined;
  /** Seam: only the runs of these tenants. */
  tenantIds?: readonly string[] | undefined;
}

export interface DueSteps {
  entered: number;
  refused: number;
  cancelled: number;
}

/** Whether somebody must hear of it: no refusal of the request, and no workspace that is being moved. */
const isFailure = (error: unknown): boolean =>
  error !== null && !(error instanceof RestoreError) && !(error instanceof TenantMovingError);

/** Does the steps that are due, the oldest first. A failure of one holds up no other. */
export async function takeDueSteps(options: DueStepsOptions): Promise<DueSteps> {
  const done: DueSteps = { entered: 0, refused: 0, cancelled: 0 };
  const due = await authDb('admin').query<{ id: string; database: string; cancelled: boolean }>(
    `select r.id::text as id, lower(t.database_id) as database, r.state = 'cancelled' as cancelled
       from platform.tenant_restore_runs r join platform.tenants t on t.id = r.tenant_id
      where (${ENTRY_DUE_SQL} or ${CANCEL_DUE_SQL})
        and ($1::uuid[] is null or t.id = any($1::uuid[]))
      order by r.created_at, r.id limit ${STEPS}`,
    [options.tenantIds ? [...options.tenantIds] : null],
  );
  if (due.length === 0) return done;
  const off = new Set(
    await unreachedOf(
      due.map(({ database }) => database),
      options.reachOf,
    ),
  );
  for (const databaseId of off) options.leftOut(databaseId);
  for (const { id, database, cancelled } of due) {
    if (off.has(database)) continue;
    if (options.left() < STEP_MS) break;
    try {
      if (cancelled) {
        if (await endCancel(id, options.source)) done.cancelled += 1;
        continue;
      }
      const answer = await enterRun(id, { leaseOwner: newId(), source: options.source });
      if (answer === 'entered') done.entered += 1;
      else if (answer !== 'held') {
        done.refused += 1;
        if (isFailure(answer.error)) options.failed(answer.error, id);
      }
    } catch (error) {
      if (error instanceof TenantReachOffError) {
        off.add(error.databaseId.toLowerCase());
        options.leftOut(error.databaseId);
      } else if (isFailure(error)) {
        options.failed(error, id);
      }
    }
  }
  return done;
}
