// TADVS09A: the child processes of `node tools/kpi/ads-reach.mjs`. Always started as
// `node --import tsx tools/kpi/ads-reach-worker.ts <mode> <json>` (never through the `tsx` command,
// whose wrapper process would take a SIGKILL meant for the worker). Every mode gets `{ seed, events,
// plant }` and draws the same plan from it (`planOf`). Modes:
//
//   seed    makes the tenants of the plan on a plan with the workflow keys and publishes their
//           workflows; prints `KAD_SEEDED [{ tenantId, workflows: [{ id, topic, where? }] }]`.
//   events  also `tenantIds`: reads numbers on stdin, one per line, and commits the events of the
//           plan up to that number, each in a change of its own. An event of `twice` is then run by
//           two runs of the product's runner at the same moment, on two connections. At the end of
//           stdin prints `KAD_TWICE { events, together }` and exits 0.
//   worker  as `pnpm worker`: `registerServerJobs`, `startWorker` as the client role, dispatching.
//           Prints `ready <pid>`; stops on SIGTERM.
//
// The handler of `workflows.event-trigger` is the product's own; around it a worker prints
// `KAD_OPEN <event>` and `KAD_END <event> <request id>`, so the tool knows what it killed.
//
// `plant` (null in a measurement) names a fault of this file only, never of product code: the job is
// defined here first, and `registerServerJobs` leaves a name it knows alone.
import { createInterface } from 'node:readline';
import { newId } from '../../packages/db/src/id.ts';
import {
  assertSafeDbRole,
  type Change,
  commitChange,
  getTenantDb,
  type JsonObject,
  setTransactionLimitMs,
  type TenantWriteTx,
  writeEvent,
} from '../../packages/db/src/index.ts';
import type { Queue, QueueJob } from '../../packages/db/src/queue.ts';
import { createTestTenant, withConn } from '../../packages/db/src/testing.ts';
import {
  defineJob,
  type JobContext,
  jobByName,
  onEvent,
  runJob,
  startWorker,
  stopOnSignal,
} from '../../packages/jobs/src/index.ts';
import { registerServerJobs } from '../../packages/server/src/jobs/index.ts';
import { WORKFLOWS_EVENT_TRIGGER_JOB } from '../../packages/server/src/jobs/workflows-event-trigger.ts';
import { runtimeReader } from '../../packages/server/src/middleware/tenant-state.ts';
import {
  eventDefOf,
  eventInput,
  whereHolds,
} from '../../packages/server/src/workflows/event-input.ts';
import { startRun } from '../../packages/server/src/workflows/runs.ts';
import { eventTriggersOf } from '../../packages/server/src/workflows/triggers.ts';
import {
  eventWorkflow,
  publishWorkflows,
} from '../../packages/server/test/advertising/reach/starts.ts';
import { WORKFLOW_EVENTS } from '../../packages/workflow/src/index.ts';
import { planOf, plantSleepMs } from './ads-reach.mjs';

interface Config {
  seed: number;
  events: number;
  plant: string | null;
  tenantIds?: string[];
}

const PLAN = 'kadprobe';
const FEATURES = ['core', 'workflows.core', 'advertising.workflows'];
/** The writer commits this many events at a time. */
const LANES = 4;

const say = (line: string) => console.log(line);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const nothing = async () => {};
/** `commitChange` needs an event; the tool's own is due a day later, so it adds no work. */
const held = (): Date => new Date(Date.now() + 24 * 60 * 60 * 1000);

// ---------- the planted faults ----------

type Start = Parameters<typeof startRun>[2];
interface Match {
  workflowId: string;
  start: Start;
}
const runtime = runtimeReader();

/** What the product's job does up to its commit: the starts this event asks for. */
async function matchesOf(ctx: JobContext): Promise<Match[]> {
  const event = ctx.event;
  const def = event ? eventDefOf(event.topic) : undefined;
  if (!event || !def) return [];
  const input = eventInput(def, event.payload);
  const waiting = await eventTriggersOf(ctx.tenantId, def.topic);
  return waiting
    .filter((w) => whereHolds(w.trigger.where, input))
    .map(({ workflowId }) => ({
      workflowId,
      start: {
        workflowId,
        trigger: { kind: 'event', topic: def.topic, outboxId: event.id, input },
        startedBy: null,
        depth: 1,
      },
    }));
}

/** The job's own change, as the product's: `start` runs in it; its audit row names the runs. */
function commitStarts(
  ctx: JobContext,
  matches: Match[],
  start: (tx: TenantWriteTx, m: Match) => ReturnType<typeof startRun>,
): Promise<unknown> {
  type Out = { started: JsonObject[]; skipped: JsonObject[] };
  const change: Change<Out> = {
    actor: ctx.actor,
    action: 'workflow.run.start',
    object: { kind: 'event', id: ctx.event?.id ?? '' },
    authorize: nothing,
    validate: nothing,
    async apply(tx) {
      const out: Out = { started: [], skipped: [] };
      for (const m of matches) {
        const r = await start(tx, m);
        if ('runId' in r) out.started.push({ workflowId: m.workflowId, runId: r.runId });
        else out.skipped.push({ workflowId: m.workflowId, reason: r.skipped });
      }
      return out;
    },
    audit: (out) => ({ topic: ctx.event?.topic ?? '', ...out }),
    events: (out) => [
      ...out.started.map((payload) => ({ topic: 'workflow.run.start', payload })),
      ...out.skipped.map((payload) => ({ topic: 'workflow.run.skip', payload })),
    ],
  };
  return ctx.commit(change);
}

const PLANTED: Record<string, (ctx: JobContext, seed: number) => Promise<void>> = {
  /** The trigger key is made without the event's id: the second event of a topic starts nothing. */
  async key_without_event(ctx) {
    const matches = await matchesOf(ctx);
    if (matches.length === 0) return;
    await commitStarts(ctx, matches, (tx, { start }) => {
      const trigger = { ...start.trigger, outboxId: ctx.event?.topic ?? '' } as Start['trigger'];
      return startRun(ctx.db, tx, { ...start, trigger }, { runtime });
    });
  },
  /** The runs are started in changes of their own, and the job's commit comes later. */
  async commit_after_start(ctx, seed) {
    const matches = await matchesOf(ctx);
    if (matches.length === 0) return;
    const results = new Map<Match, Awaited<ReturnType<typeof startRun>>>();
    for (const m of matches) results.set(m, await startRun(ctx.db, null, m.start, { runtime }));
    const event = ctx.event as NonNullable<JobContext['event']>;
    const ms = plantSleepMs(seed, (event.payload as { n: number }).n);
    // Only the time after a run was written is the one a kill must hit.
    const wrote = [...results.values()].some((r) => 'runId' in r);
    if (wrote) tell(`KAD_BETWEEN ${event.id} ${ms}`);
    await sleep(ms);
    if (wrote) tell(`KAD_AFTER ${event.id}`);
    await commitStarts(ctx, matches, async (_tx, m) => {
      const r = results.get(m);
      if (!r) throw new Error('a match without its start');
      return r;
    });
  },
};

// ---------- the jobs ----------

/** What a worker says about its event jobs; the writer, whose runs no kill hits, says nothing. */
let tell: (line: string) => void = () => {};
/** The events two runs of this process were inside the job for at the same moment. */
const together = new Set<string>();

function registerJobs({ plant, seed }: Config): void {
  if (plant !== null) {
    const planted = PLANTED[plant];
    if (!planted) throw new Error(`unknown planted fault "${plant}"`);
    const job = defineJob({
      name: WORKFLOWS_EVENT_TRIGGER_JOB,
      queue: 'automation',
      feature: 'core',
      handler: (ctx) => planted(ctx, seed),
    });
    for (const { topic } of WORKFLOW_EVENTS) onEvent(topic, job);
  }
  registerServerJobs();
  const job = jobByName(WORKFLOWS_EVENT_TRIGGER_JOB);
  if (!job) throw new Error(`the job ${WORKFLOWS_EVENT_TRIGGER_JOB} is not registered`);
  const real = job.handler;
  const inside = new Map<string, number>();
  job.handler = async (ctx) => {
    const id = ctx.event?.id ?? '-';
    const n = (inside.get(id) ?? 0) + 1;
    inside.set(id, n);
    if (n > 1) together.add(id);
    tell(`KAD_OPEN ${id}`);
    try {
      return await real(ctx);
    } finally {
      tell(`KAD_END ${id} ${ctx.actor.requestId}`);
      if (n > 1) inside.set(id, n - 1);
      else inside.delete(id);
    }
  };
}

// ---------- the modes ----------

async function seedTenants(config: Config): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    // Far over what a tenant gets here: the month's limit is not what is measured.
    await c.query('insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)', [
      PLAN,
      JSON.stringify({ 'workflows.runsPerMonth': 1_000_000_000 }),
    ]);
    for (const key of FEATURES) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
      await c.query('insert into platform.plan_features (plan_key, feature_key) values ($1, $2)', [
        PLAN,
        key,
      ]);
    }
  });
  const out: unknown[] = [];
  for (const [i, tenant] of planOf(config).tenants.entries()) {
    const { tenantId } = await createTestTenant({ planKey: PLAN, subdomain: `kad${i + 1}` });
    const workflows = tenant.workflows.map((w: object) => ({ id: newId(), ...w }));
    await publishWorkflows(
      tenantId,
      workflows.map(({ id, ...waits }) =>
        eventWorkflow(id, waits as { topic: string; where?: Record<string, string[]> }),
      ),
      null,
    );
    out.push({ tenantId, workflows });
  }
  say(`KAD_SEEDED ${JSON.stringify(out)}`);
}

/** The queue of a run outside the queue: the runner may settle its job, nothing is sent. */
const noQueue = {
  complete: async () => true,
  fail: async () => true,
  send: async () => null,
} as unknown as Queue;

/** Two runs of the event job at the same moment, each with a queue job and a connection of its own. */
async function runTwice(tenantId: string, ref: string): Promise<void> {
  const queued = (): QueueJob => ({
    id: newId(),
    queue: 'automation',
    data: { v: 1, job: WORKFLOWS_EVENT_TRIGGER_JOB, tenantId, ref, n: 0 },
    attempt: 1,
    lastAttempt: false,
    createdOn: new Date(),
  });
  const run = () => runJob(queued(), { queue: noQueue, role: 'client' });
  await Promise.all([run(), run()]);
}

async function writeEvents(config: Config): Promise<void> {
  registerJobs(config);
  const plan = planOf(config);
  let next = 0;
  let twice = 0;
  const lane = async (upTo: number) => {
    while (next < upTo) {
      const n = next++;
      const { tenant, topic, payload, delivery } = plan.events[n] as (typeof plan.events)[number];
      const tenantId = config.tenantIds?.[tenant] as string;
      const id = await commitChange<string>(getTenantDb(tenantId), {
        actor: { userId: null, staffId: null, requestId: `kadprobe:${n}` },
        action: 'kadprobe.event',
        object: { kind: 'kadprobe', id: newId() },
        authorize: nothing,
        validate: nothing,
        apply: (tx) => writeEvent(tx, { topic, payload }),
        audit: () => ({ n }),
        events: () => [{ topic: 'kadprobe.event', payload: { n }, availableAt: held() }],
      });
      if (delivery !== 'twice') continue;
      await runTwice(tenantId, id);
      twice++;
    }
  };
  for await (const line of createInterface({ input: process.stdin })) {
    const upTo = Math.min(Number(line), plan.events.length);
    await Promise.all(Array.from({ length: LANES }, () => lane(upTo)));
  }
  say(`KAD_TWICE ${JSON.stringify({ events: twice, together: together.size })}`);
}

async function worker(config: Config): Promise<void> {
  tell = say;
  setTransactionLimitMs(30000); // a worker's transaction limit, as `pnpm worker`
  await assertSafeDbRole('client');
  registerJobs(config);
  const handle = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: ['interactive', 'automation', 'bulk', 'pdf'],
    dispatch: true,
    build: null,
  });
  stopOnSignal(handle);
  say(`ready ${process.pid}`);
}

const mode = process.argv[2];
const config = JSON.parse(process.argv[3] ?? '{}') as Config;
if (mode === 'worker') {
  await worker(config);
} else {
  try {
    if (mode === 'seed') await seedTenants(config);
    else if (mode === 'events') await writeEvents(config);
    else throw new Error(`unknown mode "${mode}"`);
    process.exit(0);
  } catch (error) {
    console.error(`ads-reach-worker ${mode}: ${error instanceof Error ? error.stack : error}`);
    process.exit(1);
  }
}
