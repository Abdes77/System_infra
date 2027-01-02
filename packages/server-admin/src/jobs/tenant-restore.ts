// The staff job `staff.tenant_restore.run` (docs/design/part-38.md §2.13, §2.14; TRST1S08): it
// works on one restore run in slices. `tenantRestore.preview` and `.start` queue it with the run's
// tenant change (`jobEvent`, payload `{ runId }`); the staff worker runs it as `erp_admin` in the
// tenant the event was written in. The run is read only with `id = runId and tenant_id = <the
// job's tenant>`: a payload naming a run of another tenant reads nothing, changes nothing and
// fails the job with `wrong_tenant`. With the tenant's feature `tenant_restore` off the run ends
// `failed` `feature_off` (the worker checks no feature of a staff job, so the job does), but only
// while nothing live was changed: from the swap on the run is always brought to its end, whatever
// the feature says and however often a call fails (docs/DECISIONS.md F12-4). Otherwise
// one call advances the run for up to 20 seconds (`advanceRun`, stopped early by `ctx.signal`) and
// answers `again` after one second until the run is `done`, `failed`, `cancelled` or waits in
// `needs_command` for `pnpm tenant:restore resume`.
import { authDb } from '@erp/db';
import { defineJob, type JobContext, type JobDef, type JobResult, jobByName } from '@erp/jobs';
import {
  advanceRun,
  failRun,
  loadRestoreRun,
  RestoreError,
  RestoreRefusal,
  TENANT_RESTORE_JOB,
} from '../restore/engine.ts';
import { assertRestoreFeature } from '../restore/feature.ts';
import { type RestoreSource, restoreSource } from '../restore/source.ts';
import { registerVoiceRestoreReplay } from '../restore/voice.ts';

export { TENANT_RESTORE_JOB } from '../restore/engine.ts';
/** How long one call of the job works on its run, in milliseconds. */
export const RESTORE_JOB_BUDGET_MS = 20_000;
/** The delay of the next call while the run goes on, in seconds. */
export const RESTORE_JOB_AGAIN_SECONDS = 1;
/** The wait before new attempts of a run that stopped after its swap, in seconds. */
export const RESTORE_JOB_RETRY_SECONDS = 120;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The states the job stops in: ended, or waiting for the command. */
const STOP_STATES: ReadonlySet<string> = new Set(['done', 'failed', 'cancelled', 'needs_command']);

/** The states from the swap on: the run is brought to its end whatever the feature says. */
const FROM_SWAP: ReadonlySet<string> = new Set(['swapping', 'auth', 'finishing']);

/** What the staff paths of a restore use besides the database: the source of snapshots. */
export interface RestoreRuntime {
  /** The restore source; `restoreSource()` (from `RESTORE_SOURCE`) when absent. */
  source?: RestoreSource;
}

let runtime: RestoreRuntime = {};

/**
 * Sets what the staff procedures `tenantRestore.*` and this job use (tests: the fake source of
 * their tag); `{}` goes back to the environment's source. Answers the setting it replaced.
 */
export function setRestoreRuntime(next: RestoreRuntime): RestoreRuntime {
  const before = runtime;
  runtime = { ...next };
  return before;
}

/** The restore source of the staff paths. */
export const restoreRuntimeSource = (): RestoreSource => runtime.source ?? restoreSource();

/** A failure of the job with a code only (the runner keeps `code`; the message is withheld). */
const failure = (code: string): RestoreRefusal => new RestoreRefusal(code);

/** The handler of `staff.tenant_restore.run`. */
export async function runTenantRestoreJob(ctx: JobContext): Promise<JobResult> {
  const payload = ctx.event?.payload as { runId?: unknown } | null | undefined;
  const runId = payload?.runId;
  const eventId = ctx.event?.id;
  if (typeof runId !== 'string' || !UUID.test(runId) || typeof eventId !== 'string') {
    throw failure('invalid_payload');
  }
  // The run of this tenant only: another tenant's run is never read.
  const [row] = await authDb('admin').query<{ state: string }>(
    `select state from platform.tenant_restore_runs
      where id = $1::uuid and tenant_id = $2::uuid`,
    [runId, ctx.tenantId],
  );
  if (!row) throw failure('wrong_tenant');
  if (STOP_STATES.has(row.state)) return;
  // One lease owner per event: the job's next call goes on under the lease of the call before.
  const leaseOwner = UUID.test(eventId) ? eventId : null;
  if (leaseOwner === null) throw failure('invalid_payload');
  const source = restoreRuntimeSource();
  let refuseSwap: string | undefined;
  let end = false;
  try {
    await assertRestoreFeature(ctx.tenantId);
  } catch (error) {
    if (!(error instanceof RestoreError && error.code === 'feature_off')) throw error;
    // Rows already replaced are not left half restored: the run goes on to its end. A swap that
    // was not applied is refused by the swap itself.
    refuseSwap = 'feature_off';
    end = !FROM_SWAP.has(row.state);
  }
  let result: Awaited<ReturnType<typeof advanceRun>>;
  try {
    const options = {
      leaseOwner,
      source,
      budgetMs: RESTORE_JOB_BUDGET_MS,
      signal: ctx.signal,
      refuseSwap,
    };
    // A run that reached its swap since the look above is not ended: the next call goes on with it.
    result = end ? await failRun(runId, 'feature_off', options) : await advanceRun(runId, options);
  } catch (error) {
    const run = await loadRestoreRun(runId);
    if (!ctx.lastAttempt || run === null || run.dryRun || !FROM_SWAP.has(run.state)) throw error;
    // The tenant's rows are the restored ones and its sign-in rows may not be yet: the job never
    // gives up here. A new round of attempts starts after the wait.
    const code = error instanceof RestoreRefusal ? error.code : 'internal';
    console.error(`tenant_restore.waiting ${JSON.stringify({ runId, state: run.state, code })}`);
    return { again: { afterSeconds: RESTORE_JOB_RETRY_SECONDS } };
  }
  if (result.done || STOP_STATES.has(result.state)) return;
  return { again: { afterSeconds: RESTORE_JOB_AGAIN_SECONDS } };
}

/**
 * Registers `staff.tenant_restore.run` and the replay hook its swaps run; a second call changes
 * nothing.
 */
export function registerTenantRestoreJob(): JobDef {
  registerVoiceRestoreReplay();
  return (
    jobByName(TENANT_RESTORE_JOB) ??
    defineJob({
      name: TENANT_RESTORE_JOB,
      queue: 'staff',
      feature: 'tenant_restore',
      handler: runTenantRestoreJob,
    })
  );
}
