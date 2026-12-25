// The job `lifecycle.sweep` (docs/design/part-11.md 2.8 and 4.1, track T11A): a schedule runs it
// daily per active tenant. One run works at most 5 seconds, in batches of at most 1,000 rows:
// rows of the old outbox older than 14 days that are processed or failed, and rows of
// `jobs_done` older than 15 days whose event is in neither outbox table. Each batch that deletes
// rows is one `ctx.commit` (audit action `lifecycle.sweep`, event `lifecycle.swept` with the
// counts); a batch is looked for first, so a run with nothing to sweep writes no audit row and no
// event. A run that stops on its time with a full last batch returns `again`. After the logs, in
// the same time, the units of automations older than 180 days go (`expireUnits`, TSI1), as changes
// of their own. The SQL of the logs is
// `sweepOldLogs` of `@erp/db`, the one seam that names the log tables; every statement names the
// run's tenant.
import { type Json, type LogSweepCounts, sweepOldLogs } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { expireUnits } from '../automations/retention.ts';

export const LIFECYCLE_SWEEP_JOB = 'lifecycle.sweep';
/** The most rows one batch deletes. */
export const SWEEP_BATCH = 1000;
/** The time one run works before it leaves the rest to the next run. */
export const SWEEP_BUDGET_MS = 5000;

const totalOf = (c: LogSweepCounts): number => c.outbox + c.jobsDone;

/**
 * One run of `lifecycle.sweep`: batches until nothing is left (no `again`) or `budgetMs` (default
 * 5 s; the tests give 0 for one batch per run) is spent after a full batch (`again`). `now` is
 * the clock the ages are measured from (default: the database's).
 */
export async function lifecycleSweepRun(
  ctx: JobContext,
  options: { now?: Date; budgetMs?: number } = {},
): Promise<JobResult> {
  const started = Date.now();
  const budgetMs = options.budgetMs ?? SWEEP_BUDGET_MS;
  const over = () => Date.now() - started >= budgetMs;
  const at = options.now === undefined ? {} : { now: options.now };
  for (;;) {
    const found = await ctx.db.read((tx) =>
      sweepOldLogs(tx, { ...at, limit: SWEEP_BATCH, look: true }),
    );
    if (totalOf(found) === 0) break;
    const counts = await ctx.commit<LogSweepCounts>({
      actor: ctx.actor,
      action: 'lifecycle.sweep',
      object: { kind: 'lifecycle', id: ctx.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => sweepOldLogs(tx, { ...at, limit: SWEEP_BATCH }),
      audit: (c): Json => ({ ...c }),
      events: (c) => [{ topic: 'lifecycle.swept', payload: { ...c } }],
    });
    if (totalOf(counts) < SWEEP_BATCH) break;
    if (over()) return { again: { afterSeconds: 1 } };
  }
  return (await expireUnits(ctx, { ...at, over })) ? undefined : { again: { afterSeconds: 1 } };
}

/** Defines `lifecycle.sweep` and its daily schedule, unless this process knows it already. */
export function registerLifecycleSweepJob(): void {
  if (jobByName(LIFECYCLE_SWEEP_JOB)) return;
  const job = defineJob({
    name: LIFECYCLE_SWEEP_JOB,
    queue: 'bulk',
    feature: 'core',
    handler: (ctx) => lifecycleSweepRun(ctx),
  });
  defineSchedule({ name: LIFECYCLE_SWEEP_JOB, job, everySeconds: 86400 });
}
