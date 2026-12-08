// T02AS09: a worker process for packages/jobs/test/worker.test.ts, started as the product starts
// one: `node --import tsx` (so the process id the job writes is the worker's own, not a wrapper's).
// Argument: JSON `{ suffix, schema, tenantId, stopGraceMs }`. It sets the worker's transaction
// limit, defines the test jobs, starts the client worker on the test's scratch queue and stops on
// SIGTERM like `pnpm worker`. Imported by the test for `defineWorkerTestJobs`, so both processes
// know the same jobs (the import sets no limit). T02AS11 adds the job `limit` for
// packages/jobs/test/worker-limit.test.ts; the second review of T02AS17 the jobs `floats` and `leaves`.
import { pathToFileURL } from 'node:url';
import { type Change, setTransactionLimitMs } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  defineJob,
  type JobContext,
  type JobDef,
  startWorker,
  stopOnSignal,
} from '../../src/index.ts';

/** How long the slow job works before it commits. */
export const SLOW_MS = 3_000;
/** The topic of the effect each job commits. */
export const EFFECT_TOPIC = 'workertest.effect';

export interface WorkerTestJobs {
  /** Commits the process id, then waits until its run is cut off (interactive). */
  pid: JobDef;
  /** Says `started <ref>`, works 3 seconds, then commits the process id (automation). */
  slow: JobDef;
  /** Throws an error naming the email address and the value of its payload (interactive). */
  fails: JobDef;
  /** Says `limit <ref> <idle> <statement>`: the two timeouts inside `ctx.db.read` (interactive). */
  limit: JobDef;
  /**
   * Starts a promise it does not wait for, which rejects with an error naming the email address
   * and the value of its payload, says `floated <ref>` and ends well (automation).
   */
  floats: JobDef;
  /**
   * Says `left <ref>`, leaves a timer behind that throws an error naming the email address and
   * the value of its payload, and ends well (automation).
   */
  leaves: JobDef;
}

const effect = (ctx: JobContext, kind: string): Change<null> => ({
  actor: ctx.actor,
  action: 'workertest.effect',
  object: { kind: 'test', id: newId() },
  authorize: async () => {},
  validate: async () => {},
  apply: async () => null,
  audit: () => ({}),
  events: () => [
    { topic: EFFECT_TOPIC, payload: { kind, pid: process.pid, ref: ctx.event?.id ?? null } },
  ],
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Defines the test jobs; `suffix` keeps their names apart from other runs. */
export function defineWorkerTestJobs(suffix: string): WorkerTestJobs {
  const pid = defineJob({
    name: `workertest.pid${suffix}`,
    queue: 'interactive',
    feature: 'core',
    async handler(ctx) {
      await ctx.commit(effect(ctx, 'pid'));
      console.log(`committed ${ctx.event?.id} ${process.pid}`);
      await new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve()));
    },
  });
  const slow = defineJob({
    name: `workertest.slow${suffix}`,
    queue: 'automation',
    feature: 'core',
    async handler(ctx) {
      console.log(`started ${ctx.event?.id}`);
      await sleep(SLOW_MS);
      await ctx.commit(effect(ctx, 'slow'));
      console.log(`finished ${ctx.event?.id}`);
    },
  });
  const fails = defineJob({
    name: `workertest.fails${suffix}`,
    queue: 'interactive',
    feature: 'core',
    async handler(ctx) {
      const p = (ctx.event?.payload ?? {}) as { email?: string; value?: string };
      throw Object.assign(new Error(`could not save ${p.email}: amount ${p.value}`), {
        code: 'workertest_failed',
        detail: `${p.email} ${p.value}`,
      });
    },
  });
  const limit = defineJob({
    name: `workertest.limit${suffix}`,
    queue: 'interactive',
    feature: 'core',
    async handler(ctx) {
      const [row] = await ctx.db.read((tx) =>
        tx.query<{ idle: string; statement: string }>(
          `select current_setting('idle_in_transaction_session_timeout') as idle,
                  current_setting('statement_timeout') as statement`,
        ),
      );
      console.log(`limit ${ctx.event?.id} ${row?.idle} ${row?.statement}`);
    },
  });
  const floats = defineJob({
    name: `workertest.floats${suffix}`,
    queue: 'automation',
    feature: 'core',
    async handler(ctx) {
      const p = (ctx.event?.payload ?? {}) as { email?: string; value?: string };
      // Not waited for: the rejection belongs to no run, so it reaches the process.
      void Promise.reject(
        Object.assign(new Error(`could not notify ${p.email}: amount ${p.value}`), {
          code: 'workertest_floating',
          detail: `${p.email} ${p.value}`,
        }),
      );
      console.log(`floated ${ctx.event?.id}`);
    },
  });
  const leaves = defineJob({
    name: `workertest.leaves${suffix}`,
    queue: 'automation',
    feature: 'core',
    async handler(ctx) {
      const p = (ctx.event?.payload ?? {}) as { email?: string; value?: string };
      console.log(`left ${ctx.event?.id}`);
      // Thrown outside every promise: an uncaught exception of the process.
      setTimeout(() => {
        throw Object.assign(new Error(`could not notify ${p.email}: amount ${p.value}`), {
          code: 'workertest_uncaught',
          detail: `${p.email} ${p.value}`,
        });
      }, 0);
    },
  });
  return { pid, slow, fails, limit, floats, leaves };
}

interface ChildConfig {
  suffix: string;
  schema: string;
  tenantId: string;
  stopGraceMs: number;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setTransactionLimitMs(30000);
  const config = JSON.parse(process.argv[2] ?? '{}') as ChildConfig;
  defineWorkerTestJobs(config.suffix);
  const worker = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive', 'automation'],
    dispatch: true,
    build: null,
    schema: config.schema,
    databaseIds: ['main'],
    tenantIds: [config.tenantId],
    superviseIntervalSeconds: 1,
    stopGraceMs: config.stopGraceMs,
  });
  stopOnSignal(worker);
  console.log(`ready ${process.pid}`);
}
