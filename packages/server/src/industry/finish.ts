// The job `industry.finish` (docs/design/part-48.md D5, D6 and 4.2, Q48.807): ends what a stop left of
// the commands of `installLayers`. A command asks for it with its row and again with its version, each
// time 60 seconds ahead (`./install.ts`), so no company is looked at that installed nothing.
//
// - `written`: the version is live and only its roles are missing. They are given in every stage of the
//   account, person by person, each judged when it is given (`./roles.ts`): the roles for admins by the
//   system, a set somebody asked for only while the acting person still may. Never through the door of
//   `installLayers`: it refuses somebody who left, and the row would stay as it is for good.
// - `planned`: nothing is live yet, so it is the whole command again, through that door. A refusal
//   ends it (`undone`), and so do an account that is not open and an hour: nobody waits for it then.
// - `planned` by a repair is left alone at any age: the later look tries it again itself.
//
// It writes through the steps of the command and never with `ctx.commit`: the first commit of a job
// records its event as done (packages/jobs/src/run.ts), and a stop after it would end the job too.
import { ConfigConflictError } from '@erp/config';
import type { ValidationIssue } from '@erp/db';
import { defineJob, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { accountNow } from '../jobs/intake-run.ts';
import {
  type IndustryChange,
  InstallConflictError,
  isRepair,
  markUndone,
  openChanges,
} from './changes.ts';
import {
  carryOn,
  FINISH_AFTER_MS,
  INDUSTRY_FINISH_JOB,
  installLayers,
  refusedFor,
  runningOf,
} from './install.ts';

/** A command without a version is carried out up to this age. */
const PLANNED_FOR_MS = 3_600_000;

type Refusal = { reason: string; issues: ValidationIssue[] };
const refusal = (reason: string, path = ''): Refusal => ({
  reason,
  issues: [{ path, code: reason }],
});

/** Why the command is not carried out, by its age and the account; null: it is. */
async function refusedNow(tenantId: string, ageMs: number): Promise<Refusal | null> {
  if (!(await accountNow(tenantId)).open) return refusal('account_not_open');
  return ageMs > PLANNED_FOR_MS ? refusal('too_late') : null;
}

/** What `installLayers` refused for good; null: something failed, and the job is tried again. */
function refusedBy(error: unknown): Refusal | null {
  // Nobody is there who could look at the newer version and send the command again.
  if (error instanceof ConfigConflictError) return refusal(error.reason, 'expectedVersion');
  return refusedFor(error);
}

/** Its layers were taken back: the row is `undone` already. */
const rolledBack = (error: unknown): boolean =>
  error instanceof InstallConflictError && error.reason === 'rolled_back';

async function endPlanned(ctx: JobContext, change: IndustryChange, ageMs: number): Promise<void> {
  const { tenantId, db, actor, signal } = ctx;
  let refused = await refusedNow(tenantId, ageMs);
  if (!refused) {
    const { by, add, activate, roles, expectedVersion } = change.asked;
    try {
      await installLayers(
        {
          ...{ tenantId, commandId: change.commandId, by, add, roles, expectedVersion },
          ...(activate === null ? {} : { activate }),
        },
        { signal },
      );
    } catch (error) {
      if (rolledBack(error)) return;
      refused = refusedBy(error);
      if (!refused) throw error;
    }
  }
  // Nothing is written when the row is `undone` by now, or when another call wrote its version.
  if (refused) await markUndone(db, actor, change, 'planned', refused.reason, refused.issues);
}

async function endWritten({ tenantId, signal }: JobContext, change: IndustryChange): Promise<void> {
  try {
    await carryOn(await runningOf(tenantId, change.commandId, change.asked, { signal }), change);
  } catch (error) {
    if (!rolledBack(error)) throw error;
  }
}

/** One run: every command of the company that is older than 60 seconds and not at its end. */
export async function finishInstalls(ctx: JobContext): Promise<JobResult> {
  const open = (await openChanges(ctx.db)).filter(
    ({ change }) => change.state === 'written' || !isRepair(change.asked.by),
  );
  // One that cannot be ended now does not keep the others from their end.
  const failed: unknown[] = [];
  let youngestMs = Number.POSITIVE_INFINITY;
  for (const { change, ageMs } of open) {
    if (ageMs < FINISH_AFTER_MS) {
      youngestMs = Math.min(youngestMs, ageMs);
      continue;
    }
    ctx.signal.throwIfAborted();
    try {
      await (change.state === 'written' ? endWritten(ctx, change) : endPlanned(ctx, change, ageMs));
    } catch (error) {
      failed.push(error);
    }
  }
  if (failed.length > 0) throw failed[0];
  // Somebody may still be at work on it. Its own look may be this one, by a clock that is ahead.
  if (youngestMs < FINISH_AFTER_MS) {
    return { again: { afterSeconds: Math.ceil((FINISH_AFTER_MS - youngestMs) / 1000) } };
  }
}

/** Defines `industry.finish`, unless this process knows it already. */
export function registerIndustryFinishJob(): void {
  if (jobByName(INDUSTRY_FINISH_JOB)) return;
  defineJob({
    name: INDUSTRY_FINISH_JOB,
    queue: 'interactive',
    feature: 'core',
    // Asks the stage itself: what is live gets its roles in every stage, and nothing starts in an
    // account that is not open. An event that waited would keep its day's part of the outbox open.
    account: 'records',
    handler: finishInstalls,
  });
}
