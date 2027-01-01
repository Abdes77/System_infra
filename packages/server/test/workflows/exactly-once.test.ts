// KW3: a record step's effect happens once however often its job is repeated (docs/design/
// part-08.md 2.30, 2.42, 4.5; step T08ES04). Each run creates one record (`createRecord`) and
// updates its trigger record (`updateRecord`, a value that is not the same when computed again:
// `probability + 1`, so only the step run's command id keeps a second write out). Crashes are
// injected here only, by module mocks of the engine's own files (the way test/isolation/faults.ts
// mocks modules; no product file has a switch for it), at each point:
//   (a) after `store.create` or `store.update` returned and before the step's `ctx.commit`: the
//       principal's store (`principalFor`) throws once the write is done;
//   (b) `ctx.commit` failing after the effect was written: `advanceRun`, inside the step's
//       commit, throws once, so the commit rolls back;
//   (c) the same job delivered again after it was done: every step run's job is queued again.
// A crash is an error the job does not catch: part 2 retries it (the harness at once).
// The full body (ERP_KW=1) runs 200 runs as a `trigger` principal and 200 as a role and prints
// `KW3 duplicates=<n> doubleUpdates=<n> runs=400`; heavy tests stay out of `pnpm verify`, so
// without the flag a smoke case runs 5 runs through each crash point with the same assertions.
import type { ConfigObject } from '@erp/config';
import { commitChange, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { RecordRow, RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { runtimeReader } from '../../src/middleware/tenant-state.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { startRun, WORKFLOWS_STEP_JOB } from '../../src/workflows/runs.ts';
import { setStepRuntime } from '../../src/workflows/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  NAME,
  PROBABILITY,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const POINTS = ['afterCreate', 'afterUpdate', 'commitCreate', 'commitUpdate'] as const;
type Point = (typeof POINTS)[number];

/** The crashes still to inject, by run id, and how many were injected. */
const faults = vi.hoisted(() => ({
  armed: new Map<string, Set<string>>(),
  createSteps: new Set<string>(),
  updateSteps: new Set<string>(),
  injected: { afterCreate: 0, afterUpdate: 0, commitCreate: 0, commitUpdate: 0 } as Record<
    string,
    number
  >,
  /** Takes `point` of run `runId` when it is armed: true once. */
  take(runId: string, point: string): boolean {
    const armed = this.armed.get(runId);
    if (!armed?.delete(point)) return false;
    this.injected[point] = (this.injected[point] ?? 0) + 1;
    return true;
  },
}));

const crash = (point: string) =>
  Object.assign(new Error(`KW3: injected crash ${point}`), { code: 'E_KW3_CRASH' });

// (a) The store of the run's principal crashes once after its create or update was written.
vi.mock('../../src/workflows/principal.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/workflows/principal.ts')>();
  const principalFor: typeof real.principalFor = async (db, run, stepRunId) => {
    const principal = await real.principalFor(db, run, stepRunId);
    const store = new Proxy(principal.store, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop !== 'create' && prop !== 'update') return value;
        const point = prop === 'create' ? 'afterCreate' : 'afterUpdate';
        return async (...args: unknown[]) => {
          const written = await (value as (...a: unknown[]) => Promise<unknown>).apply(
            target,
            args,
          );
          if (faults.take(run.id, point)) throw crash(point);
          return written;
        };
      },
    });
    return { ...principal, store };
  };
  return { ...real, principalFor };
});

// (b) The step's commit fails once, after the step's effect was written by the store.
vi.mock('../../src/workflows/advance.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/workflows/advance.ts')>();
  const advanceRun: typeof real.advanceRun = async (tx, run, stepRun, outcome, opts) => {
    const point = faults.createSteps.has(stepRun.stepId)
      ? 'commitCreate'
      : faults.updateSteps.has(stepRun.stepId)
        ? 'commitUpdate'
        : null;
    if (point && outcome.kind === 'done' && faults.take(run.id, point)) throw crash(point);
    return real.advanceRun(tx, run, stepRun, outcome, opts);
  };
  return { ...real, advanceRun };
});

/** A service role that reads, creates and updates deals. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e501';
const botRole = {
  id: BOT_ROLE,
  kind: 'role',
  key: 'x_kw3_bot',
  rev: 1,
  body: {
    name: { en: 'KW3 bot' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true }, create: { allow: true }, update: { allow: true } } },
  },
} as ConfigObject;

type Kind = 'user' | 'role';
const S = {
  user: { create: newId(), update: newId() },
  role: { create: newId(), update: newId() },
};
const W = { user: newId(), role: newId() };
for (const kind of ['user', 'role'] as const) {
  faults.createSteps.add(S[kind].create);
  faults.updateSteps.add(S[kind].update);
}
const COPY_PREFIX = 'KW3 copy of ';
const bodyOf = (kind: Kind) => ({
  name: { en: `KW3 ${kind}` },
  enabled: true,
  start: S[kind].create,
  trigger: { kind: 'button', typeId: DEAL },
  runAs: kind === 'user' ? { kind: 'trigger' } : { kind: 'role', roleId: BOT_ROLE },
  steps: [
    {
      id: S[kind].create,
      type: 'createRecord',
      typeId: DEAL,
      values: { [NAME]: { formula: `"${COPY_PREFIX}" & name` }, [STAGE]: { formula: 'stage' } },
      saveAs: 'copy',
      next: S[kind].update,
    },
    {
      id: S[kind].update,
      type: 'updateRecord',
      target: { kind: 'trigger' },
      values: { [PROBABILITY]: { formula: 'probability + 1' } },
    },
  ],
});
const workflows = (['user', 'role'] as const).map(
  (kind) =>
    ({
      id: W[kind],
      kind: 'workflow',
      key: `x_kw3_${kind}`,
      rev: 1,
      body: bodyOf(kind),
    }) as ConfigObject,
);

let ws: Workspace;
let admin: RecordStore;
let sales: RecordStore;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [botRole, ...workflows]);
  await overrideFeatures(ws.tenantId, { 'workflows.core': true });
  resetJobs();
  registerServerJobs();
  setStepRuntime(runtimeReader());
  const storeOf = async (userId: string) =>
    (await principalOf(ws.db, { kind: 'user', userId, roleId: null }, 'wf-kw3-test')).store;
  admin = await storeOf(ws.members.admin.userId);
  sales = await storeOf(ws.members.sales.userId);
}, 120_000);

afterAll(async () => {
  setStepRuntime(null);
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
  );
  resetJobs();
}, 30_000);

const asOwner = <T>(fn: (tx: SqlRunner & { tenantId: string }) => Promise<T>): Promise<T> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn({ tenantId: ws.tenantId, query: (sql, params) => c.query(sql, params) });
    await c.query('commit');
    return out;
  });

const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 20_000 });

interface Planned {
  kind: Kind;
  points: Point[];
  name: string;
  trigger: RecordRow;
  runId: string;
}

/** Every deal of the tenant, read by the admin. */
async function allDeals(): Promise<RecordRow[]> {
  const rows: RecordRow[] = [];
  let cursor: string | undefined;
  do {
    const page = await admin.list({
      typeId: DEAL,
      limit: 200,
      ...(cursor === undefined ? {} : { cursor }),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return rows;
}

/** The runs' rows and step runs, as the table owner reads them. */
const runRows = (runIds: string[]) =>
  asOwner(async (tx) => {
    const runs = await tx.query<{ id: string; status: string; steps_done: number }>(
      `select id::text, status, steps_done from tenant.workflow_runs
        where tenant_id = $1 and id = any($2::uuid[]) order by id`,
      [tx.tenantId, runIds],
    );
    const steps = await tx.query<{ id: string; run_id: string; status: string; output: unknown }>(
      `select id::text, run_id::text, status, output from tenant.workflow_step_runs
        where tenant_id = $1 and run_id = any($2::uuid[]) order by run_id, seq`,
      [tx.tenantId, runIds],
    );
    return { runs, steps };
  });

/** (c): every step run's job queued again, as a second delivery would bring it. */
async function deliverAgain(steps: { id: string; run_id: string }[]): Promise<void> {
  await commitChange(ws.db, {
    actor: { userId: null, staffId: null, requestId: 'kw3-test' },
    action: 'test.requeue',
    object: { kind: 'test', id: ws.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      for (const s of steps) {
        await enqueueJob(tx, WORKFLOWS_STEP_JOB, { runId: s.run_id, stepRunId: s.id });
      }
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.requeue', payload: {} }],
  });
}

/**
 * Runs `plan.length` runs, each crashing at its points, then delivers every job again; resolves
 * to the duplicate creates and the double updates over all runs (each asserted 0 by the caller).
 */
async function kw3(
  label: string,
  plan: { kind: Kind; points: Point[] }[],
): Promise<{ duplicates: number; doubleUpdates: number; runs: number }> {
  const before = { ...faults.injected };
  const planned: Planned[] = [];
  for (const [i, p] of plan.entries()) {
    const name = `${label} ${p.kind} ${i} ${newId()}`;
    const trigger = await sales.create(DEAL, {
      values: { [NAME]: name, [STAGE]: 'lead', [PROBABILITY]: 0 },
    });
    const started = await startRun(
      ws.db,
      null,
      {
        workflowId: W[p.kind],
        trigger: { kind: 'button', recordId: trigger.id, commandId: newId() },
        startedBy: ws.members.sales.userId,
        depth: 1,
      },
      { runtime: runtimeReader() },
    );
    if (!('runId' in started)) throw new Error(`skipped: ${started.skipped}`);
    faults.armed.set(started.runId, new Set(p.points));
    planned.push({ ...p, name, trigger, runId: started.runId });
  }
  await runJobs();
  const runIds = planned.map((p) => p.runId);
  const done = await runRows(runIds);
  // Every crash was injected (none is left armed) and every run finished.
  for (const p of planned) expect(faults.armed.get(p.runId)?.size ?? 0).toBe(0);
  for (const point of POINTS) {
    const wanted = plan.filter((p) => p.points.includes(point)).length;
    expect((faults.injected[point] ?? 0) - (before[point] ?? 0), point).toBe(wanted);
  }
  expect(done.runs.map((r) => [r.status, r.steps_done])).toEqual(runIds.map(() => ['done', 2]));
  expect(done.steps.every((s) => s.status === 'done')).toBe(true);
  expect(done.steps).toHaveLength(runIds.length * 2);

  // (c) Every job again: nothing runs and nothing changes.
  await deliverAgain(done.steps);
  await runJobs();
  expect(await runRows(runIds)).toEqual(done);

  const deals = await allDeals();
  const copies = new Map<string, number>();
  const byId = new Map(deals.map((d) => [d.id, d]));
  for (const d of deals) {
    const n = d.values[NAME];
    if (typeof n === 'string' && n.startsWith(COPY_PREFIX)) {
      const of = n.slice(COPY_PREFIX.length);
      copies.set(of, (copies.get(of) ?? 0) + 1);
    }
  }
  let duplicates = 0;
  let doubleUpdates = 0;
  for (const p of planned) {
    const created = copies.get(p.name) ?? 0;
    expect(created, `${p.name}: one created record`).toBeGreaterThanOrEqual(1);
    duplicates += created - 1;
    const now = byId.get(p.trigger.id);
    if (!now) throw new Error(`${p.name}: the trigger deal is gone`);
    expect(now.version, `${p.name}: one update`).toBeGreaterThanOrEqual(p.trigger.version + 1);
    doubleUpdates += now.version - (p.trigger.version + 1);
    if (now.values[PROBABILITY] !== 1) doubleUpdates += 1;
  }
  // The record a run saved is the one record it created.
  const saved = await asOwner((tx) =>
    tx.query<{ id: string; copy: string }>(
      `select id::text, vars->'copy'->>'id' as copy from tenant.workflow_runs
        where tenant_id = $1 and id = any($2::uuid[])`,
      [tx.tenantId, runIds],
    ),
  );
  for (const p of planned) {
    const copyId = saved.find((r) => r.id === p.runId)?.copy;
    expect(byId.get(copyId ?? '')?.values[NAME]).toBe(`${COPY_PREFIX}${p.name}`);
  }
  return { duplicates, doubleUpdates, runs: planned.length };
}

describe('KW3 smoke: 5 runs through each crash point', () => {
  it('creates one record and writes one update version per run', async () => {
    // Points 0 to 3 crash once each; every run (point 4 too) gets its jobs again (c).
    const plan = Array.from({ length: 25 }, (_, i) => ({
      kind: (i % 2 === 0 ? 'user' : 'role') as Kind,
      points: i % 5 < POINTS.length ? [POINTS[i % 5] as Point] : [],
    }));
    const result = await kw3('smoke', plan);
    // Written to stdout itself: the runner shows it whatever its reporter does with console output.
    process.stdout.write(
      `KW3 smoke duplicates=${result.duplicates} doubleUpdates=${result.doubleUpdates} runs=${result.runs}\n`,
    );
    expect(result).toEqual({ duplicates: 0, doubleUpdates: 0, runs: 25 });
  }, 60_000);
});

describe.runIf(process.env.ERP_KW === '1')('KW3: 200 runs per principal kind', () => {
  it('0 duplicate effects in 400 runs', async () => {
    const startedAt = Date.now();
    // Per kind: points 0 to 3 alone, all four in one run, none; every run gets its jobs again.
    const plan = (['user', 'role'] as const).flatMap((kind) =>
      Array.from({ length: 200 }, (_, i) => ({
        kind,
        points: i % 6 < 4 ? [POINTS[i % 6] as Point] : i % 6 === 4 ? [...POINTS] : [],
      })),
    );
    const result = await kw3('full', plan);
    const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
    process.stdout.write(
      `KW3 duplicates=${result.duplicates} doubleUpdates=${result.doubleUpdates} runs=${result.runs}\n`,
    );
    process.stdout.write(`KW3 seconds=${seconds}\n`);
    expect(result).toEqual({ duplicates: 0, doubleUpdates: 0, runs: 400 });
  }, 1_800_000);
});
