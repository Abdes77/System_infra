// The replay hook `intake.stop` of a tenant restore (docs/design/part-40-core.md section 3;
// autobuild/SPEC.md Q40.111): what becomes of the imports of a customer's data. A restore brings
// the projects, their runs, files, links and ledger back to the restore point (`restore`), while
// the staged rows stay as they are live (`transient`). So no run of that time may go on by itself,
// and nothing staged may be previewed or loaded beside records it was not read for.
//
// Importing this file registers the hook. `engine.ts` imports it, which every way into a restore
// passes: the staff job, `pnpm tenant:restore`, the rehearsal. `REPLAY_REQUIRED` (replay.ts) refuses
// a run without it.
//
// One statement a table, each naming only the rows it changes, so that the swap takes no longer
// than an update of those rows, and a finished run or a project without a preview keeps every
// column. The rows themselves (`intake_rows`, `intake_keys`) are left to the sweep, which deletes
// those of a `stale` table and of a project that is gone.
import type { TenantWriteTx } from '@erp/db';
import { type RestoreReplayHook, registerRestoreReplay } from './replay.ts';

/** The name `REPLAY_REQUIRED` asks for. */
export const INTAKE_STOP = 'intake.stop';
/** The `error_code` of a run a restore ended. */
export const RESTORED = 'restored';

async function stopIntake(tx: TenantWriteTx): Promise<void> {
  // The projects first, as every writer of the intake.
  await tx.query(
    `update tenant.intake_projects
        set preview_run_id = null, plan_to_ask = '[]'
      where tenant_id = $1::uuid and (preview_run_id is not null or plan_to_ask <> '[]')`,
    [tx.tenantId],
  );
  // The ledger stays as it is, and `batch_import_id` with it: the sweep or the next preview settles
  // its rows from the history, which went back together with the records.
  await tx.query(
    `update tenant.intake_runs
        set state = 'failed', error_code = $2, finished_at = now(), asked_at = null
      where tenant_id = $1::uuid and state in ('queued', 'running', 'paused')`,
    [tx.tenantId, RESTORED],
  );
  // A file whose bytes went after the restore point is found out by the next collect (`file_gone`).
  await tx.query(
    `update tenant.intake_sources set state = 'uploaded'
      where tenant_id = $1::uuid and state = 'staged'`,
    [tx.tenantId],
  );
  await tx.query(
    `update tenant.intake_objects set state = 'stale'
      where tenant_id = $1::uuid and state <> 'stale'`,
    [tx.tenantId],
  );
}

export const intakeStop: RestoreReplayHook = { name: INTAKE_STOP, run: stopIntake };

/** Takes the hook out again (tests): every restore is then refused `replay_missing:intake.stop`. */
export const removeIntakeStop = registerRestoreReplay(intakeStop);
