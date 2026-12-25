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
// The modes of KAD21 (`loadPlanOf`; `{ seed, tenants, events }`). They find the tenants by their
// subdomains `kad<n>`: 5,000 ids are longer than an argument may be.
//
//   seed21  makes its tenants on the CRM template, each with a published configuration of its own,
//           and prints `KAD_SEEDED` as above.
//   load    reads `{ from, to, seconds }` per line on stdin and commits the events
//           from `from` to before `to`, evenly over that time; prints `KAD_SENT { from, to, lateMs }`
//           (how far behind its times it was at most).
//   meter   a worker as above; prints `KAD_METER {...}` every 2 seconds: what it
//           ran, the entries of the trigger index, the configuration reads per event, its memory.
//   pages   makes a workspace with 1,000 records; prints `KAD_PAGES { tenantId }`, then reads
//           `{ calls, gapMs }` per line on stdin, calls `records.list` through the app as a signed-in
//           user, one call after another, and prints `KAD_CALLS [<ms>, ...]`.
//   cron    one pass of `drainOnce`, as the cron route runs it, per line on stdin; prints
//           `KAD_DRAIN {...}` each.
//
// The handler of `workflows.event-trigger` is the product's own; around it a worker prints
// `KAD_OPEN <event>` and `KAD_END <event> <request id>`, so the tool knows what it killed.
//
// `plant` (null in a measurement) names a fault of this file only, never of product code: the job is
// defined here first, and `registerServerJobs` leaves a name it knows alone.
import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import { createInterface } from 'node:readline';
import type { ConfigObject, Pin } from '../../packages/config/src/index.ts';
import { setStoreSeam } from '../../packages/config/src/server/store.ts';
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
  drainOnce,
  type JobContext,
  jobByName,
  onEvent,
  registeredJobs,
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
import { startRun, WORKFLOWS_STEP_JOB } from '../../packages/server/src/workflows/runs.ts';
import {
  eventTriggersOf,
  triggerIndexVersion,
} from '../../packages/server/src/workflows/triggers.ts';
import {
  eventWorkflow,
  publishWorkflows,
} from '../../packages/server/test/advertising/reach/starts.ts';
import { WORKFLOW_EVENTS } from '../../packages/workflow/src/index.ts';
import { seedTemplate, templatesDir } from '../seed/templates.mjs';
import { loadPlanOf, planOf, plantSleepMs } from './ads-reach.mjs';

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

/** The plan both measurements put their tenants on: `core` and the two workflow keys. */
async function makePlan(): Promise<void> {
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
}

async function seedTenants(config: Config): Promise<void> {
  await makePlan();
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

/** Runs what is registered as `pnpm worker` does, until SIGTERM. */
async function work(): Promise<void> {
  setTransactionLimitMs(30000); // a worker's transaction limit, as `pnpm worker`
  await assertSafeDbRole('client');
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

async function worker(config: Config): Promise<void> {
  tell = say;
  registerJobs(config);
  await work();
}

// ---------- the modes of KAD21 ----------

interface LoadConfig {
  seed: number;
  tenants: number;
  events: number;
}

/** Tenants seeded at a time, and events committed at a time when the times are close together. */
const SEED_LANES = 8;
const LOAD_LANES = 8;
/** The records of the workspace whose list is timed. */
const PAGE_RECORDS = 1000;

async function* linesIn<T>(): AsyncGenerator<T> {
  for await (const line of createInterface({ input: process.stdin })) yield JSON.parse(line) as T;
}

/** Calls `each` with 0 to `n - 1`, `lanes` at a time. */
async function inLanes(n: number, lanes: number, each: (i: number) => Promise<void>) {
  let next = 0;
  const lane = async () => {
    while (next < n) await each(next++);
  };
  await Promise.all(Array.from({ length: lanes }, lane));
}

/** The CRM template, published in this database when it is not yet, as the pin of its version. */
async function crmPin(): Promise<Pin> {
  const actor = { userId: null, staffId: null, requestId: 'kadprobe-seed' };
  const { version } = await withConn('admin', 'platform', (c) =>
    seedTemplate(c, actor, `${templatesDir}/crm`),
  );
  return withConn('admin', 'platform', async (c) => {
    const [row] = await c.query(`select id::text as id from platform.templates where key = 'crm'`);
    return { templateId: row?.id as string, version };
  });
}

async function seedLoad(config: LoadConfig): Promise<void> {
  await makePlan();
  const pin = await crmPin();
  const { tenants } = loadPlanOf(config);
  const out: unknown[] = [];
  await inLanes(tenants.length, SEED_LANES, async (i) => {
    const { tenantId } = await createTestTenant({ planKey: PLAN, subdomain: `kad${i + 1}` });
    const workflows = (tenants[i]?.workflows ?? []).map((w) => ({ id: newId(), ...w }));
    const objects: ConfigObject[] = workflows.map(({ id, topic }) => eventWorkflow(id, { topic }));
    await publishWorkflows(tenantId, objects, null, [pin]);
    out[i] = { tenantId, workflows };
  });
  // Longer than the pipe takes at once, and this process exits next: wait until it is written.
  await new Promise<void>((resolve) => {
    process.stdout.write(`KAD_SEEDED ${JSON.stringify(out)}\n`, () => resolve());
  });
}

/** The ids of the seeded tenants, in the order of the plan. */
function seededTenants(): Promise<string[]> {
  return withConn('migrator', 'platform', async (c) => {
    const rows = await c.query(
      `select id::text as id from platform.tenants where subdomain ~ '^kad[0-9]+$'
        order by substr(subdomain, 4)::int`,
    );
    return rows.map((r) => r.id as string);
  });
}

async function load(config: LoadConfig): Promise<void> {
  const plan = loadPlanOf(config);
  const tenantIds = await seededTenants();
  for await (const { from, to, seconds } of linesIn<{
    from: number;
    to: number;
    seconds: number;
  }>()) {
    const start = Date.now();
    const gap = (seconds * 1000) / (to - from);
    let lateMs = 0;
    await inLanes(to - from, LOAD_LANES, async (i) => {
      const due = start + i * gap;
      if (due > Date.now()) await sleep(due - Date.now());
      lateMs = Math.max(lateMs, Date.now() - due);
      const { tenant, topic, payload } = plan.events[from + i] as (typeof plan.events)[number];
      await commitChange<void>(getTenantDb(tenantIds[tenant] as string), {
        actor: { userId: null, staffId: null, requestId: `kadprobe:${from + i}` },
        action: 'kadprobe.event',
        object: { kind: 'kadprobe', id: newId() },
        authorize: nothing,
        validate: nothing,
        apply: nothing,
        audit: () => ({ n: from + i }),
        events: () => [{ topic, payload }],
      });
    });
    say(`KAD_SENT ${JSON.stringify({ from, to, lateMs: Math.round(lateMs) })}`);
  }
}

const METER_MS = 2000;

async function meter(): Promise<void> {
  const tenantIds = await seededTenants();
  registerServerJobs();
  const seen = {
    eventJobs: 0,
    stepJobs: 0,
    jobs: 0,
    failed: 0,
    indexMax: 0,
    reads: 0,
    readsMax: 0,
  };
  // The event a configuration was read for. The seam runs in every read of a whole published
  // configuration (not in the look at its version number), in the job that asked for it.
  const event = new AsyncLocalStorage<string>();
  const readsOf = new Map<string, number>();
  setStoreSeam(async () => {
    const id = event.getStore();
    if (id === undefined) return;
    const n = (readsOf.get(id) ?? 0) + 1;
    readsOf.set(id, n);
    seen.reads++;
    seen.readsMax = Math.max(seen.readsMax, n);
  });
  for (const job of registeredJobs()) {
    const real = job.handler;
    const trigger = job.name === WORKFLOWS_EVENT_TRIGGER_JOB;
    job.handler = async (ctx) => {
      try {
        return trigger ? await event.run(ctx.event?.id ?? '-', () => real(ctx)) : await real(ctx);
      } catch (error) {
        seen.failed++;
        throw error;
      } finally {
        seen.jobs++;
        if (job.name === WORKFLOWS_STEP_JOB) seen.stepJobs++;
        if (trigger) {
          seen.eventJobs++;
          // The index grows and shrinks in one turn, inside a job: after each job is every state.
          let entries = 0;
          for (const id of tenantIds) if (triggerIndexVersion(id) !== null) entries++;
          seen.indexMax = Math.max(seen.indexMax, entries);
        }
      }
    };
  }
  setInterval(() => {
    const { rss, heapUsed } = process.memoryUsage();
    const mb = (n: number) => Math.round(n / 1024 / 1024);
    const cpuMs = Math.round(process.cpuUsage().user / 1000 + process.cpuUsage().system / 1000);
    say(
      `KAD_METER ${JSON.stringify({ at: Date.now(), ...seen, cpuMs, rssMb: mb(rss), heapMb: mb(heapUsed) })}`,
    );
  }, METER_MS);
  await work();
}

async function pages(): Promise<void> {
  // Only here: they bring the whole API with them, which the other processes do not have.
  const { testApp } = await import('../../packages/server/src/testing.ts');
  const { crmWorkspace, DEAL, NAME, STAGE } = await import(
    '../../packages/server/test/procedures/support.ts'
  );
  const ws = await crmWorkspace('standard');
  const as = testApp().as(ws.members.admin.session, ws.host);
  const call = async (procedure: string, input: unknown) => {
    const from = performance.now();
    const { status, data } = await as.call(procedure, input);
    const ms = performance.now() - from;
    if (status !== 200) throw new Error(`${procedure} answered ${status}`);
    return { ms, data };
  };
  for (let n = 0; n < PAGE_RECORDS; n++) {
    const values = { [NAME]: `Deal ${n}`, [STAGE]: 'lead' };
    await call('records.create', { typeId: DEAL, values });
  }
  const input = { typeId: DEAL, sort: [{ field: NAME, dir: 'asc' }], limit: 25 };
  const rows = ((await call('records.list', input)).data as { rows: unknown[] }).rows.length;
  if (rows !== input.limit) throw new Error(`the list shows ${rows} records`);
  say(`KAD_PAGES ${JSON.stringify({ tenantId: ws.tenantId })}`);
  for await (const { calls, gapMs } of linesIn<{ calls: number; gapMs: number }>()) {
    const took: number[] = [];
    for (let n = 0; n < calls; n++) {
      const { ms } = await call('records.list', input);
      took.push(Math.round(ms * 100) / 100);
      await sleep(Math.max(0, gapMs - ms));
    }
    say(`KAD_CALLS ${JSON.stringify(took)}`);
  }
}

async function cron(): Promise<void> {
  registerServerJobs();
  for await (const { budgetMs } of linesIn<{ budgetMs: number }>()) {
    const done = await drainOnce({
      budgetMs,
      role: 'client',
      kind: 'worker',
      queues: ['interactive', 'automation', 'bulk', 'pdf'],
      dispatch: true,
    });
    say(`KAD_DRAIN ${JSON.stringify(done)}`);
  }
}

const mode = process.argv[2];
const given: unknown = JSON.parse(process.argv[3] ?? '{}');
const config = given as Config;
if (mode === 'worker') {
  await worker(config);
} else if (mode === 'meter') {
  await meter();
} else {
  try {
    if (mode === 'seed') await seedTenants(config);
    else if (mode === 'events') await writeEvents(config);
    else if (mode === 'seed21') await seedLoad(given as LoadConfig);
    else if (mode === 'load') await load(given as LoadConfig);
    else if (mode === 'pages') await pages();
    else if (mode === 'cron') await cron();
    else throw new Error(`unknown mode "${mode}"`);
    process.exit(0);
  } catch (error) {
    console.error(`ads-reach-worker ${mode}: ${error instanceof Error ? error.stack : error}`);
    process.exit(1);
  }
}
