// T02AS18: the child processes of `pnpm kpi:jobs` (tools/kpi/jobs.mjs). Always started as
// `node --import tsx tools/kpi/jobs-worker.ts <mode> <json>` (never through the `tsx` command,
// whose wrapper process would take a SIGKILL meant for the worker). Modes:
//
//   worker  registers the probe jobs and runs `startWorker` like `pnpm worker` (client role,
//           queues `interactive` and `automation`, dispatching); stops on SIGTERM.
//   seed    {"tenants":n}: a plan with feature `core` and n tenants; prints `KJ_TENANTS [ids]`.
//   events  {"tenantIds":[..],"topic":"..","total":n,"gapMs":ms}: commits n events, one per
//           transaction, round robin over the tenants, with `gapMs` between two commits.
//   queue   {"tenantId":"..","job":"..","total":n,"batch":m}: queues n explicit jobs of one
//           tenant with `enqueueJob`, m per transaction.
//
// The probe jobs (tools only, never product code) write one audit row per event and job, action
// `kjprobe.effect`, whose detail carries the event (`ref`), the job, the start time of the handler
// and the process id. `KJ_PROBE=unsafe` (a switch of this file only) writes that row outside
// `ctx.commit`, so a run cut off after it leaves the effect without "done" and the next run writes
// it again: the harness must then see double effects.
import { pathToFileURL } from 'node:url';
import { newId } from '../../packages/db/src/id.ts';
import {
  type Actor,
  assertSafeDbRole,
  type Change,
  commitChange,
  getTenantDb,
  setTransactionLimitMs,
} from '../../packages/db/src/index.ts';
import { createTestTenant, withConn } from '../../packages/db/src/testing.ts';
import {
  defineJob,
  enqueueJob,
  type JobContext,
  onEvent,
  startWorker,
  stopOnSignal,
} from '../../packages/jobs/src/index.ts';

/** The topic of the KJ1 events; jobs `kjprobe.a` and `kjprobe.b` take each. */
export const DELIVERY_TOPIC = 'kjprobe.delivery';
/** The topic of the KJ2 events; job `kjprobe.delay` takes each. */
export const DELAY_TOPIC = 'kjprobe.delay';
/** The topic of the KJ3 events of the second tenant; job `kjprobe.fair` (automation) takes each. */
export const FAIR_TOPIC = 'kjprobe.fair';
/** The explicit automation job the first tenant of KJ3 queues 2,000 times. */
export const FLOOD_JOB = 'kjprobe.flood';
/** The action of the audit row each probe run writes. */
export const EFFECT_ACTION = 'kjprobe.effect';
/** The topic of the event that change carries (nobody takes it). */
const EFFECT_TOPIC = 'kjprobe.effect';
/**
 * `commitChange` needs one event per change. The tool's own bookkeeping events (the effect of a
 * probe run, a batch of queued jobs) are due a day later, so they add no dispatch or `@settle`
 * work to the queue being measured; the database is dropped by the next run.
 */
const held = (): Date => new Date(Date.now() + 24 * 60 * 60 * 1000);
const PLAN = 'kjprobe';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const between = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

/** The change of one probe effect: one audit row with the start time and the process id. */
function effect(ctx: JobContext, startedAt: Date, actor: Actor): Change<null> {
  const ref = ctx.event?.id ?? null;
  return {
    actor,
    action: EFFECT_ACTION,
    object: { kind: 'kjprobe', id: ref ?? ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => null,
    audit: () => ({ ref, job: ctx.job, pid: process.pid, startedAt: startedAt.toISOString() }),
    events: () => [{ topic: EFFECT_TOPIC, payload: { ref, job: ctx.job }, availableAt: held() }],
  };
}

/**
 * One probe run: some work, the effect, some more work. Safe: the effect through `ctx.commit`
 * (with "done" in the same transaction). Unsafe: in a transaction of its own, so a run cut off in
 * the work after it leaves the effect without "done".
 */
async function probe(ctx: JobContext, beforeMs: number, afterMs: number): Promise<void> {
  const startedAt = new Date();
  if (beforeMs > 0) await sleep(beforeMs);
  if (process.env.KJ_PROBE === 'unsafe') {
    await commitChange(ctx.db, effect(ctx, startedAt, ctx.actor));
  } else {
    await ctx.commit(effect(ctx, startedAt, ctx.actor));
  }
  if (afterMs > 0) await sleep(afterMs);
}

/** Registers the probe jobs of the three readings in this process. */
export function defineProbeJobs(): void {
  // KJ1: two jobs per event, each working 30 to 200 ms before and after its effect, so a kill
  // lands in the middle of runs.
  for (const name of ['kjprobe.a', 'kjprobe.b']) {
    const job = defineJob({
      name,
      queue: 'interactive',
      feature: 'core',
      handler: (ctx) => probe(ctx, between(30, 200), between(30, 200)),
    });
    onEvent(DELIVERY_TOPIC, job);
  }
  // KJ2: the effect at once; its start time is what the reading needs.
  onEvent(
    DELAY_TOPIC,
    defineJob({
      name: 'kjprobe.delay',
      queue: 'interactive',
      feature: 'core',
      handler: (ctx) => probe(ctx, 0, 0),
    }),
  );
  // KJ3: the flood works 150 ms per job; the second tenant's job is quick.
  defineJob({
    name: FLOOD_JOB,
    queue: 'automation',
    feature: 'core',
    handler: (ctx) => probe(ctx, 150, 0),
  });
  onEvent(
    FAIR_TOPIC,
    defineJob({
      name: 'kjprobe.fair',
      queue: 'automation',
      feature: 'core',
      handler: (ctx) => probe(ctx, 0, 0),
    }),
  );
}

const actor = (): Actor => ({ userId: null, staffId: null, requestId: `kjprobe:${newId()}` });

/** One write of the tool: `apply` runs inside the tenant's write transaction. */
function writing(
  action: string,
  apply: Change<null>['apply'],
  events: ReturnType<Change<null>['events']>,
): Change<null> {
  return {
    actor: actor(),
    action,
    object: { kind: 'kjprobe', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => events,
  };
}

async function seed(config: { tenants: number }): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(`insert into platform.plans (key, name) values ($1, $1) on conflict do nothing`, [
      PLAN,
    ]);
    await c.query(`insert into platform.features (key) values ('core') on conflict do nothing`);
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key) values ($1, 'core')
       on conflict do nothing`,
      [PLAN],
    );
  });
  const ids: string[] = [];
  for (let i = 0; i < config.tenants; i++) {
    ids.push((await createTestTenant({ planKey: PLAN, subdomain: `kj${i + 1}` })).tenantId);
  }
  console.log(`KJ_TENANTS ${JSON.stringify(ids)}`);
}

async function events(config: {
  tenantIds: string[];
  topic: string;
  total: number;
  gapMs: number;
}): Promise<void> {
  const started = Date.now();
  for (let i = 0; i < config.total; i++) {
    const tenantId = config.tenantIds[i % config.tenantIds.length] as string;
    // A steady rate: commit i is due at i * gapMs after the start.
    const due = started + i * config.gapMs;
    if (config.gapMs > 0 && due > Date.now()) await sleep(due - Date.now());
    await commitChange(
      getTenantDb(tenantId),
      writing('kjprobe.event', async () => null, [{ topic: config.topic, payload: { n: i } }]),
    );
  }
  console.log(`KJ_COMMITTED ${config.total}`);
}

async function queue(config: {
  tenantId: string;
  job: string;
  total: number;
  batch: number;
}): Promise<void> {
  let queued = 0;
  while (queued < config.total) {
    const n = Math.min(config.batch, config.total - queued);
    const from = queued;
    await commitChange(
      getTenantDb(config.tenantId),
      writing(
        'kjprobe.queue',
        async (tx) => {
          for (let i = 0; i < n; i++) await enqueueJob(tx, config.job, { n: from + i });
          return null;
        },
        [{ topic: 'kjprobe.queued', payload: { from, n }, availableAt: held() }],
      ),
    );
    queued += n;
  }
  console.log(`KJ_COMMITTED ${queued}`);
}

async function worker(): Promise<void> {
  setTransactionLimitMs(30000); // a worker's transaction limit, as `pnpm worker`
  await assertSafeDbRole('client');
  defineProbeJobs();
  const handle = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive', 'automation'],
    dispatch: true,
    build: null,
  });
  stopOnSignal(handle);
  console.log(`ready ${process.pid}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2] ?? 'worker';
  const config = JSON.parse(process.argv[3] ?? '{}');
  if (mode === 'worker') {
    await worker();
  } else {
    try {
      if (mode === 'seed') await seed(config);
      else if (mode === 'events') await events(config);
      else if (mode === 'queue') await queue(config);
      else throw new Error(`unknown mode "${mode}"`);
      process.exit(0);
    } catch (error) {
      console.error(`jobs-worker ${mode}: ${error instanceof Error ? error.message : error}`);
      process.exit(1);
    }
  }
}
