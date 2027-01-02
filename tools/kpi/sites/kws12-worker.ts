// A process of the worker for KWS12 (./kws12.mjs): `node --import tsx tools/kpi/sites/kws12-worker.ts
// <json>` with `{ schedules, hurried, holdMs }`, its environment pointed at the measurement's own database. It is
// `pnpm worker` (apps/worker/src/main.ts): the same jobs, queues and limits. Different are only the
// schedules, which are those named here, and that it tells of each run of `sites.visits` and
// `sites.visits-clean` on a line of its own, told when it happens, so that a killed process has told
// what it was doing:
//
//   KWS12 {"on":"run", run, job, tenant, queued}        a run began
//   KWS12 {"on":"change", run}                          its transaction is open
//   KWS12 {"on":"changed", run, ms}                     and has ended, after so long
//   KWS12 {"on":"ran", run, again}                      the run ended
//   KWS12 {"on":"asked", ms, tenants, named}            the question of `among`
//   KWS12 {"on":"probe", waited}                        an automation job began, so long after its event
//
// Each line has the time `at` in milliseconds. `holdMs`, in a trial alone: a transaction stays open so much
// longer before it ends, so that a kill meets it however busy the machine is.
import { assertSafeDbRole, setTransactionLimitMs } from '../../../packages/db/src/index.ts';
import {
  defineJob,
  type JobContext,
  jobByName,
  onEvent,
  registeredSchedules,
  startWorker,
  stopOnSignal,
} from '../../../packages/jobs/src/index.ts';
import { registerServerJobs } from '../../../packages/server/src/index.ts';
import {
  SITES_VISITS_CLEAN_JOB,
  SITES_VISITS_JOB,
} from '../../../packages/server/src/sites/visits/jobs.ts';

export const PROBE_TOPIC = 'kws12.probe';

const { schedules, hurried, holdMs } = JSON.parse(process.argv[2] ?? '{}') as {
  schedules: string[];
  hurried: boolean;
  holdMs: number;
};
// Written at once: a pipe of this process takes it before the next step begins.
const tell = (line: Record<string, unknown>): void => {
  process.stdout.write(`KWS12 ${JSON.stringify({ at: Date.now(), ...line })}\n`);
};

setTransactionLimitMs(30_000);
await assertSafeDbRole('client');
registerServerJobs();

let runs = 0;
for (const name of [SITES_VISITS_JOB, SITES_VISITS_CLEAN_JOB]) {
  const job = jobByName(name);
  if (!job) throw new Error(`no job ${name}`);
  const { handler } = job;
  // Around the product's handler, which is called with a context that differs in `commit` alone.
  job.handler = async (ctx: JobContext) => {
    runs += 1;
    const run = runs;
    const queued = Date.parse(ctx.idempotencyKey.slice(`${name}:${ctx.tenantId}:`.length));
    tell({ on: 'run', run, job: name, tenant: ctx.tenantId, queued });
    const commit: JobContext['commit'] = async (change) => {
      let from = 0;
      const told = Object.create(change) as typeof change;
      told.apply = async (tx) => {
        from = performance.now();
        tell({ on: 'change', run });
        const done = await change.apply(tx);
        if (holdMs > 0) await new Promise((resolve) => setTimeout(resolve, holdMs));
        return done;
      };
      try {
        return await ctx.commit(told);
      } finally {
        if (from > 0) tell({ on: 'changed', run, ms: performance.now() - from });
      }
    };
    const result = await handler({ ...ctx, commit });
    tell({ on: 'ran', run, again: typeof result === 'object' && result !== null });
    return result;
  };
}
for (const schedule of registeredSchedules()) {
  const { among } = schedule;
  if (!among || !schedules.includes(schedule.name)) continue;
  schedule.among = async (databaseId, tenantIds, withinMs) => {
    const from = performance.now();
    const named = await among(databaseId, tenantIds, withinMs);
    tell({
      on: 'asked',
      schedule: schedule.name,
      ms: performance.now() - from,
      tenants: tenantIds.length,
      named: named.length,
    });
    return named;
  };
}

onEvent(
  PROBE_TOPIC,
  defineJob({
    name: PROBE_TOPIC,
    queue: 'automation',
    feature: 'core',
    handler: async (ctx) => {
      tell({ on: 'probe', waited: Date.now() - Number(ctx.event?.createdAt) });
    },
  }),
);

const worker = await startWorker({
  role: 'client',
  kind: 'worker',
  queues: ['interactive', 'automation', 'bulk', 'pdf', 'webhooks'],
  dispatch: true,
  build: null,
  scheduleNames: schedules,
  ...(hurried ? { superviseIntervalSeconds: 1, scheduleEveryMs: 500 } : {}),
});
stopOnSignal(worker);
tell({ on: 'ready' });
