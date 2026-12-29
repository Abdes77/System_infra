// T02AS19: the worker of the upgrade rehearsal (tools/rehearse/upgrade.mjs, KPI K4). It runs as
// `apps/worker/src/main.ts` does: `registerServerJobs()`, then `startWorker` as the client role
// on the queues `interactive`, `automation`, `bulk`, `pdf` and `webhooks`, dispatching, with the build of
// `BUILD_ID` (trimmed; null when empty) in its heartbeat; it stops on SIGTERM and exits 0. Always
// started as `node --import tsx tools/rehearse/worker.ts` (never through the `tsx` command, whose
// wrapper process would take a signal meant for the worker).
//
// Before it starts it registers the rehearsal's probe jobs (tools only, never product code):
//
//   rehearsal.probe    takes `record.updated` in both builds.
//   rehearsal.probe.b  takes `record.created`, registered only with `REHEARSAL_BUILD=B`: a
//                      subscriber only the new build has.
//
// Each run writes one audit row, action `rehearsal.probe`, object the event, detail
// `{ ref, job, build, pid }`, through `ctx.commit` (with "done" in the same transaction), so the
// rehearsal counts an event run twice as two audit rows of one job.
import { pathToFileURL } from 'node:url';
import {
  type Actor,
  assertSafeDbRole,
  type Change,
  setTransactionLimitMs,
} from '../../packages/db/src/index.ts';
import { assertDispatchConfigured } from '../../packages/db/src/queue.ts';
import {
  defineJob,
  type JobContext,
  onEvent,
  startWorker,
  stopOnSignal,
} from '../../packages/jobs/src/index.ts';
import { registerServerJobs } from '../../packages/server/src/jobs/index.ts';

/** The probe of `record.updated`, in both builds. */
export const PROBE = 'rehearsal.probe';
/** The probe of `record.created`, in build B only. */
export const PROBE_B = 'rehearsal.probe.b';
/** The action of the audit row each probe run writes. */
export const EFFECT_ACTION = 'rehearsal.probe';
/**
 * The topic of the event the effect's change carries (`commitChange` needs one). It is due a
 * day later, so it adds no dispatch work to the rehearsal; the database is rebuilt by the next.
 */
const EFFECT_TOPIC = 'rehearsal.effect';
const held = (): Date => new Date(Date.now() + 24 * 60 * 60 * 1000);

/** The build of a worker: `BUILD_ID` trimmed, or null when it is empty or unset. */
export function buildOf(value: string | undefined): string | null {
  return value?.trim() || null;
}

/** The change of one probe run: one audit row naming the event, the job and the build. */
function effect(ctx: JobContext, build: string | null, actor: Actor): Change<null> {
  const ref = ctx.event?.id ?? null;
  return {
    actor,
    action: EFFECT_ACTION,
    object: { kind: 'rehearsal', id: ref ?? ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({ ref, job: ctx.job, build, pid: process.pid }),
    events: () => [{ topic: EFFECT_TOPIC, payload: { ref, job: ctx.job }, availableAt: held() }],
  };
}

/** Registers the probe jobs of this build: `rehearsal.probe`, and `rehearsal.probe.b` on B. */
export function defineProbeJobs(build: string | null, withB: boolean): void {
  const handler = async (ctx: JobContext) => {
    await ctx.commit(effect(ctx, build, ctx.actor));
  };
  onEvent(
    'record.updated',
    defineJob({ name: PROBE, queue: 'interactive', feature: 'core', handler }),
  );
  if (withB) {
    onEvent(
      'record.created',
      defineJob({ name: PROBE_B, queue: 'interactive', feature: 'core', handler }),
    );
  }
}

async function main(): Promise<void> {
  setTransactionLimitMs(30000); // a worker's transaction limit, as `pnpm worker`
  try {
    await assertSafeDbRole('client');
    assertDispatchConfigured();
  } catch (error) {
    console.error(
      `rehearsal worker refuses to start: ${error instanceof Error ? error.message : error}`,
    );
    process.exit(1);
  }
  const build = buildOf(process.env.BUILD_ID);
  registerServerJobs();
  defineProbeJobs(build, process.env.REHEARSAL_BUILD === 'B');
  const worker = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive', 'automation', 'bulk', 'pdf', 'webhooks'],
    dispatch: true,
    build,
  });
  stopOnSignal(worker);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
