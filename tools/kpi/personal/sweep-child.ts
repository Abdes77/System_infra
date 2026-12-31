// The sweep of the personal layer in processes of its own, for KUP7 and KUP13 (commands:
// child-io.ts): seeds workspaces, makes single runs through the real runner (one of them killed),
// or is the one worker of the measure. The part here is that of the sweep's tests: a user's things
// are rows, and its sweep deletes those titled `lost`. A single run at a given time (`at`) has the
// parts of the product instead, for KUP7's second half, whose workspaces are fields-world.ts.
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { Pin } from '../../../packages/config/src/index.ts';
import { commitVersion } from '../../../packages/config/src/server/index.ts';
import { resetLoaderCaches } from '../../../packages/config/src/server/loader.ts';
import { newId } from '../../../packages/db/src/id.ts';
import {
  assertSafeDbRole,
  commitChange,
  getTenantDb,
  setTransactionLimitMs,
  type TenantWriteTx,
} from '../../../packages/db/src/index.ts';
import { openQueue, type Queue, type WorkQueueName } from '../../../packages/db/src/queue.ts';
import { createTestTenant, withConn } from '../../../packages/db/src/testing.ts';
import {
  defineJob,
  defineSchedule,
  enqueueJob,
  type JobContext,
  jobByName,
  runJob,
  startWorker,
  type WorkerHandle,
} from '../../../packages/jobs/src/index.ts';
import { PERSONAL_SWEEP_JOB } from '../../../packages/server/src/jobs/personal-sweep.ts';
import { type SweepOptions, sweepRun } from '../../../packages/server/src/personal/sweep.ts';
import { seedTenant } from '../../../packages/server/src/testing.ts';
import {
  addMembers,
  auditOf,
  type SweepTenant,
  seedUsers,
  stateOf,
  thingsPart,
} from '../../../packages/server/test/personal/sweep-support.ts';
import { ROLE_IDS } from '../../../packages/server/test/procedures/support.ts';
import { seedPlan, unique } from '../../../packages/server/test/request-path/support.ts';
import { readTemplate, seedTemplate, templatesDir } from '../../seed/templates.mjs';
import { note, serve } from './child-io.ts';
import { ownCommands } from './fields-world.ts';

const DAY = 86_400_000;
const actor = { userId: null, staffId: null, requestId: 'kpi-sweep' };
const parts = [thingsPart(2)];
const ago = (days: number) => new Date(Date.now() - days * DAY);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const change = (tenantId: string, apply: (tx: TenantWriteTx) => Promise<void>) =>
  commitChange(getTenantDb(tenantId), {
    actor,
    action: 'kpi.seed',
    object: { kind: 'kpi', id: 'seed' },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    // Due a day later, so that the measure's own events are no work for the queue it measures.
    events: () => [{ topic: 'kpi.seeded', payload: {}, availableAt: new Date(Date.now() + DAY) }],
  });

// ---- seeding

const crm = join(templatesDir, 'crm');
let pin: Pin | undefined;

/** A workspace on the CRM template with `count` members of the role `sales` beside its owner. */
async function workspace(count: number): Promise<SweepTenant & { members: string[] }> {
  if (pin === undefined) {
    const { version } = (await withConn('admin', 'platform', (c) =>
      seedTemplate(c, actor, crm),
    )) as { version: number };
    pin = { templateId: (readTemplate(crm) as { id: string }).id, version };
  }
  const email = `${unique('kpi')}@example.test`;
  const seeded = await seedTenant({ subdomain: unique('kpi'), plan: 'standard', users: [email] });
  const { tenantId } = seeded;
  const db = getTenantDb(tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pin],
    doc: { schemaVersion: 1, objects: [] },
  });
  const t = { tenantId, db, member: seeded.users[email] as string };
  const members = await addMembers(t, count);
  await change(tenantId, async (tx) => {
    await tx.query(
      `insert into tenant.user_roles (tenant_id, user_id, role_id)
       select $1::uuid, id, $3::uuid from unnest($2::uuid[]) id`,
      [tenantId, members, ROLE_IDS.sales],
    );
  });
  return { ...t, members };
}

/**
 * `count` small workspaces alike, each with six users in the order the sweep takes them: every kind
 * of commit occurs in a run, and the kinds take turns.
 */
async function six({ count }: { count: number }) {
  const made: { tenantId: string; names: Record<string, string> }[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = await workspace(3);
    const [first, back, second] = t.members as [string, string, string];
    const users = [
      { name: 'member', id: first, things: ['kept', 'lost', 'lost', 'lost'] },
      { name: 'gone', id: newId(), goneSince: ago(40), things: ['a', 'b', 'c'] },
      { name: 'back', id: back, goneSince: ago(40), things: ['kept', 'lost'] },
      { name: 'leaver', id: newId(), things: ['kept', 'lost'] },
      { name: 'gone too', id: newId(), goneSince: ago(40), things: ['a'] },
      { name: 'member too', id: second, things: ['kept'] },
    ];
    for (const [at, { id, ...row }] of users.entries()) {
      await seedUsers(t, [id], { ...row, sweptAt: ago(20 - at) });
    }
    made.push({
      tenantId: t.tenantId,
      names: Object.fromEntries(users.map(({ id, name }) => [id, name])),
    });
  }
  return made;
}

/** One workspace with `users` users of the part, `gone` of them for 40 days. */
async function many({ users, gone }: { users: number; gone: number }) {
  const t = await workspace(users - gone);
  const things = ['kept', 'lost'];
  await seedUsers(t, t.members, { things });
  const left = Array.from({ length: gone }, () => newId());
  if (gone > 0) await seedUsers(t, left, { goneSince: ago(40), things });
  return t.tenantId;
}

/**
 * The tenants of KUP13: `full` workspaces with `users` users of the part, others up to `tenants`
 * with none, and `probes` more tenants for the probe jobs, whose plan lacks the sweep's feature, so
 * that the schedule makes no job for them.
 */
async function fleet(input: { tenants: number; full: number; users: number; probes: number }) {
  for (let i = 0; i < input.full; i += 1) await many({ users: input.users, gone: 0 });
  const empty = await seedPlan(['core']);
  for (let i = input.full; i < input.tenants; i += 1) await createTestTenant({ planKey: empty });
  const probing = await seedPlan([PROBE_FEATURE]);
  const probeTenants: string[] = [];
  for (let i = 0; i < input.probes; i += 1) {
    probeTenants.push((await createTestTenant({ planKey: probing })).tenantId);
  }
  return probeTenants;
}

async function state({ tenantId }: { tenantId: string }) {
  const t = { tenantId, db: getTenantDb(tenantId), member: '' };
  return { users: await stateOf(t), commits: (await auditOf(t)).length };
}

// ---- single runs

/** The runner's queue for a job that is in none: what it says of the job is not needed. */
const noQueue = {
  complete: async () => true,
  fail: async () => true,
  send: async () => newId(),
} as unknown as Queue;

let kill = Number.POSITIVE_INFINITY;
let did: string[] = [];
let sweeping: SweepOptions = { parts };

/**
 * One run for the tenant, its context made by the real runner as for a job of the schedule. With
 * `killAfter` the process kills itself with SIGKILL right after that commit, before anything else.
 * With `at` (milliseconds) the parts are those of the product and the run judges by that time.
 */
async function once(input: { tenantId: string; killAfter?: number; at?: number }) {
  const { tenantId, killAfter, at } = input;
  kill = killAfter ?? Number.POSITIVE_INFINITY;
  sweeping = at === undefined ? { parts } : { now: new Date(at) };
  // Days lie between two sweeps at given times, and a process keeps roles for 30 seconds alone.
  if (at !== undefined) resetLoaderCaches();
  did = [];
  const job = {
    id: newId(),
    queue: 'bulk' as const,
    data: { v: 1, job: PERSONAL_SWEEP_JOB, tenantId, ref: null, n: 0 },
    attempt: 1,
    lastAttempt: false,
    createdOn: new Date(),
  };
  const started = performance.now();
  const outcome = await runJob(job, { queue: noQueue, role: 'client' });
  return { outcome, did, ms: performance.now() - started };
}

const committing =
  (ctx: JobContext): JobContext['commit'] =>
  async (given) => {
    const result = await ctx.commit(given);
    did.push(String((given.audit(result) as { did?: unknown }).did));
    if (did.length >= kill) process.kill(process.pid, 'SIGKILL');
    return result;
  };

/** The product's job by its name, queue, feature and schedule, with the part of this file. */
defineSchedule({
  name: PERSONAL_SWEEP_JOB,
  everySeconds: 86_400,
  job: defineJob({
    name: PERSONAL_SWEEP_JOB,
    queue: 'bulk',
    feature: 'core',
    async handler(ctx) {
      const started = performance.now();
      let outcome = 'failed';
      try {
        const result = await sweepRun({ ...ctx, commit: committing(ctx) }, sweeping);
        outcome = result === undefined ? 'done' : 'again';
        return result;
      } finally {
        const ms = performance.now() - started;
        note('run', { tenantId: ctx.tenantId, outcome, ms, endedAt: Date.now() });
      }
    },
  }),
});

// ---- the worker and the probes

/** A feature no other tenant of the measure needs. */
const PROBE_FEATURE = 'audit.log';
const PROBES = ['interactive', 'automation', 'bulk'] as const;
for (const place of PROBES) {
  defineJob({
    name: `kpi.probe.${place}`,
    queue: place,
    feature: PROBE_FEATURE,
    // From the commit to the start of the handler, as KJ2 and KJ3 take it.
    handler: async ({ event }) =>
      note('probe', { place, id: event?.id, waitedMs: Date.now() - Number(event?.createdAt) }),
  });
}

/** Makes the queues, so that something can be sent before the worker starts. */
async function queues() {
  const queue = await openQueue({});
  await queue.ensureQueues();
  await queue.close({ timeoutMs: 1000 });
}

/** Queues the tenant's run as a schedule does. */
async function send({ tenantId }: { tenantId: string }) {
  const queue = await openQueue({});
  await queue.send('bulk', { v: 1, job: PERSONAL_SWEEP_JOB, tenantId, ref: null, n: 0 });
  await queue.close({ timeoutMs: 1000 });
}

let handle: WorkerHandle | undefined;
/** Becomes a worker as `pnpm worker` is one, which knows the sweep and the probes. */
async function work({ of, schedule }: { of: WorkQueueName[]; schedule: boolean }) {
  setTransactionLimitMs(30_000);
  await assertSafeDbRole('client');
  handle = await startWorker({
    role: 'client',
    kind: 'worker',
    queues: of,
    dispatch: true,
    build: null,
    scheduleNames: schedule ? [PERSONAL_SWEEP_JOB] : [],
  });
}
const stop = async () => handle?.stop();

let probing = true;
/**
 * Commits a probe job for each place every `gapMs`, the tenants in turn, until `quiet` is asked.
 * Answers the ids by place with the time of their commit.
 */
async function probe({ tenantIds, gapMs }: { tenantIds: string[]; gapMs: number }) {
  const sent: { place: string; id: string; at: number }[] = [];
  const started = Date.now();
  for (let i = 0; probing; i += 1) {
    // A steady rate: commit i is due at i * gapMs, however long the one before took.
    await sleep(Math.max(0, started + i * gapMs - Date.now()));
    const at = Date.now();
    await change(tenantIds[i % tenantIds.length] as string, async (tx) => {
      for (const place of PROBES) {
        sent.push({ place, at, id: await enqueueJob(tx, `kpi.probe.${place}`, {}) });
      }
    });
  }
  return sent;
}
const quiet = async () => {
  probing = false;
};

if (!jobByName(PERSONAL_SWEEP_JOB)) throw new Error('the sweep is not defined');
serve({ six, many, fleet, state, once, queues, send, work, stop, probe, quiet, ...ownCommands });
