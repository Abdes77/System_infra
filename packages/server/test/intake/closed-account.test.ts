// An import whose workspace is closed for not paying while it runs, and opened again (merge of main
// 44bf6a0d1, finding SHOULD 1): the event of the run is dropped, and the first sweep after the
// opening sends it again, however short or long the workspace was closed. Through the real
// dispatcher and runner; the sweep is called as the schedule does, once and at the time of the test.
import { getTenantDb, OUTBOX_SOURCE } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { jobByName } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCollector } from '../../src/intake/collect.ts';
import { COLLECT_JOB, LOAD_JOB, PROPOSE_JOB, type RunState } from '../../src/intake/store.ts';
import { addSource } from '../../src/intake/uploads.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { registerIntakeCollectJob, runIntakeCollect } from '../../src/jobs/intake-collect.ts';
import { registerIntakeProposeJob, runIntakePropose } from '../../src/jobs/intake-propose.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { contextOf } from '../files/jobs-support.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import type { Workspace } from '../procedures/support.ts';
import { handedLoad, registerLoadStandIn, whatIsLeft, writeSome } from './load-support.ts';
import {
  call,
  intakeWorkspace,
  logOf,
  okOf,
  pagesCollector,
  sql,
  stageTables,
  type Tables,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

let ws: Workspace;
let unregister = () => {};
/** Page 2 asks for a person. */
let signedOut = false;

beforeAll(async () => {
  useLocalStore();
  ws = await intakeWorkspace();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [ws.tenantId],
    ),
  );
  resetJobs();
  // A page, and a table, a slice.
  registerIntakeCollectJob({ sliceMs: 0 });
  registerIntakeProposeJob({ sliceMs: 0 });
  // The turn that settles the batch and ends; `intake.load` itself, once it is there, does more.
  registerLoadStandIn();
  registerServerJobs();
  unregister = registerCollector(
    'files',
    pagesCollector({
      pages: ['one', 'two', 'three'],
      before: (n) => (n === 1 && signedOut ? { state: 'paused', code: 'sign_in' } : undefined),
      write: async () => {},
    }),
  );
}, 120_000);
beforeEach(async () => {
  signedOut = false;
  await lateBy(null);
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
  );
});
afterAll(async () => {
  unregister();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    for (const table of ['failures', 'due']) {
      await c.query(`delete from jobs.${table} where tenant_id = $1::uuid`, [ws.tenantId]);
    }
  });
  resetJobs();
  vi.unstubAllEnvs();
}, 30_000);

/** Days since the last invoice went unpaid: `restricted` from 14, `shut` from 30; null: paid. */
const lateBy = (days: number | null) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
       values ($1::uuid, now() - make_interval(days => $2::int), now())
       on conflict (tenant_id) do update
         set past_due_since = excluded.past_due_since, updated_at = now()`,
      [ws.tenantId, days],
    ),
  );

const as = async (path: string, input: unknown) =>
  okOf(await call(ws, ws.members.admin.session, `intake.${path}`, input));
const TABLES: Tables = {
  people: { 'First name': ['Ada', 'Bo'], Email: ['ada@example.com', 'bo@example.com'] },
  firms: { Id: ['C-1', 'C-2'], Name: ['Acme', 'Bolt'] },
};
const JOBS = { collect: COLLECT_JOB, propose: PROPOSE_JOB } as const;
type Kind = keyof typeof JOBS;

/** A project and what starts a run of `kind` in it. */
async function begun(kind: Kind): Promise<{ projectId: string; runId: string }> {
  const { projectId } = await as('projects.create', { name: 'Move' });
  if (kind === 'collect') {
    await addSource(
      getTenantDb(ws.tenantId),
      { userId: null, staffId: null, requestId: 'closed-account-test' },
      { projectId, name: 'a.csv', bytes: bytesOf('Id\n1\n'), limits: {} },
    );
    return { projectId, runId: (await as('collect.start', { projectId })).runId };
  }
  await stageTables(ws, projectId, TABLES);
  return { projectId, runId: (await as('plan.propose', { projectId, expectedVersion: 0 })).runId };
}
/** Runs the jobs of the workspace; the outcomes of the job of `kind`. */
const work = async (kind: Kind): Promise<string[]> =>
  (await runJobsUntilIdle({ tenantIds: [ws.tenantId] }))
    .filter((r) => r.job === JOBS[kind])
    .map((r) => r.outcome);
/** One slice of the run by hand, which leaves its event in the queue. */
const slice = (kind: Kind, runId: string) => {
  const ctx = contextOf(JOBS[kind], getTenantDb(ws.tenantId), { runId });
  if (kind === 'collect') return runIntakeCollect(ctx, { sliceMs: 0 });
  // So little work a call that the tables are typed one by one first.
  return runIntakePropose(ctx, { sliceMs: 0, maxWork: 1 });
};
const sweep = () => runIntakeSweep(contextOf('intake.sweep', getTenantDb(ws.tenantId), undefined));
const stateOf = async (runId: string) =>
  (
    await sql<{ state: RunState; code: string | null }>(
      ws,
      `select state, error_code as code from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    )
  )[0];
/** How many events of the run's job are neither done nor dropped. */
const openEvents = async (runId: string): Promise<number> =>
  (
    await sql<{ n: number }>(
      ws,
      `select count(*)::int as n from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and topic like 'job.intake.%' and payload->>'runId' = $2
          and processed_at is null`,
      [runId],
    )
  )[0]?.n ?? 0;
/** Moves what the run and its project remember `days` into the past. */
const age = async (runId: string, days: number) => {
  await sql(
    ws,
    `update tenant.intake_runs
        set created_at = created_at - make_interval(days => $3::int),
            started_at = started_at - make_interval(days => $3::int),
            progress_at = progress_at - make_interval(days => $3::int)
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId, days],
  );
};

describe('a workspace closed while an import runs, and opened again', () => {
  it.each<[Kind, RunState]>([
    ['collect', 'queued'],
    ['collect', 'running'],
    ['propose', 'queued'],
    ['propose', 'running'],
  ])(
    '%s, %s: the event is dropped, the first sweep after the opening asks again, the run is done',
    async (kind, state) => {
      const { runId } = await begun(kind);
      if (state === 'running') {
        expect(await slice(kind, runId)).toEqual({ again: { afterSeconds: 0 } });
      }
      expect(await stateOf(runId)).toEqual({ state, code: null });
      await lateBy(15);
      expect(await work(kind)).toEqual(['skipped']);
      // Nothing stays open in the outbox, and the run is as it was.
      expect(await openEvents(runId)).toBe(0);
      expect(await stateOf(runId)).toEqual({ state, code: null });
      await sweep();
      expect(await work(kind), 'the sweep starts nothing meanwhile').toEqual([]);

      await lateBy(null);
      // Minutes after its last step: the sweep does not wait for the hour a run may be quiet.
      await sweep();
      expect((await work(kind)).at(-1)).toBe('done');
      expect(await stateOf(runId)).toEqual({ state: 'done', code: null });
    },
    30_000,
  );

  it('a paused collect waits for its person, who lets it go on', async () => {
    signedOut = true;
    const { projectId, runId } = await begun('collect');
    await work('collect');
    const paused = { state: 'paused', code: 'sign_in' };
    expect(await stateOf(runId)).toEqual(paused);
    await lateBy(15);
    await sweep();
    await lateBy(null);
    await sweep();
    expect(await work('collect')).toEqual([]);
    expect(await stateOf(runId)).toEqual(paused);
    signedOut = false;
    expect((await as('collect.start', { projectId })).runId).toBe(runId);
    await work('collect');
    expect(await stateOf(runId)).toEqual({ state: 'done', code: null });
  }, 30_000);

  it.each<Kind>(['collect', 'propose'])(
    '%s: closed for 20 days, the run is not `stalled` for that',
    async (kind) => {
      const { runId } = await begun(kind);
      await lateBy(31);
      expect(await work(kind)).toEqual(['skipped']);
      await age(runId, 20);
      await sweep();
      await lateBy(null);
      await sweep();
      expect(await stateOf(runId)).toEqual({ state: 'queued', code: null });
      await work(kind);
      expect(await stateOf(runId)).toEqual({ state: 'done', code: null });
    },
    30_000,
  );

  it('nor when the event the account dropped was the one the sweep of the day before sent', async () => {
    const { runId } = await begun('collect');
    await age(runId, 9);
    // The sweep asks; before the job comes to it the workspace is closed, for less than a day.
    await sql(
      ws,
      `update tenant.intake_runs set asked_at = now() - interval '23 hours'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    );
    await lateBy(15);
    expect(await work('collect')).toEqual(['skipped']);
    await lateBy(null);
    await sweep();
    await work('collect');
    expect(await stateOf(runId)).toEqual({ state: 'done', code: null });
  }, 30_000);

  it('a load whose import ended just before: the end of the import is noted, and asked for again', async () => {
    const load = await handedLoad(ws, ['Acme', 'Bolt']);
    while (await writeSome(ws, load.importId, 10));
    const turns = async () =>
      (await runJobsUntilIdle({ tenantIds: [ws.tenantId] }))
        .filter((r) => r.job === LOAD_JOB)
        .map((r) => r.outcome);
    const waiting = {
      ...{ run: ['running', null], import: 'done' },
      ...{ rows: ['handed', 'handed'], links: [] },
    };
    await lateBy(15);
    // The event of the import, which names no run.
    expect(await turns()).toEqual(['skipped']);
    const noted = async () =>
      (await logOf(ws, load.runId)).filter((l) => l.name === 'intake.run.drop').length;
    expect(await noted()).toBe(1);
    await sweep();
    expect(await turns(), 'the sweep starts nothing meanwhile').toEqual([]);
    expect(await whatIsLeft(ws, load)).toEqual(waiting);

    await lateBy(null);
    await sweep();
    expect(await turns()).toEqual(['done']);
    expect(await whatIsLeft(ws, load)).toEqual({
      ...{ run: ['done', null], import: 'done' },
      ...{ rows: ['written', 'written'], links: ['i:1', 'i:2'] },
    });
  }, 30_000);

  it('the end of an ordinary import is dropped without a note', async () => {
    const load = await handedLoad(ws, ['Acme']);
    await sql(
      ws,
      `update tenant.intake_runs set batch_import_id = null
        where tenant_id = $1::uuid and id = $2::uuid`,
      [load.runId],
    );
    while (await writeSome(ws, load.importId, 10));
    const before = await logOf(ws);
    await lateBy(15);
    const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    expect(ran.filter((r) => r.job === LOAD_JOB).map((r) => r.outcome)).toEqual(['skipped']);
    expect(await logOf(ws)).toEqual(before);
  }, 30_000);

  it('a dropped event of a run that is over, or of none, notes nothing', async () => {
    const { projectId, runId } = await begun('collect');
    await as('runs.cancel', { projectId, runId });
    await slice('collect', runId);
    expect(await stateOf(runId)).toEqual({ state: 'cancelled', code: null });
    const before = (await logOf(ws, runId)).length;
    await lateBy(15);
    // The events of the start and of the cancel.
    expect(await work('collect')).toEqual(['skipped', 'skipped']);
    expect((await logOf(ws, runId)).length).toBe(before);
    expect(await stateOf(runId)).toEqual({ state: 'cancelled', code: null });
  });

  it('a dropped event that names the run of another workspace notes nothing there', async () => {
    const { runId } = await begun('collect');
    const before = await logOf(ws, runId);
    const other = await intakeWorkspace();
    const ctx = contextOf(COLLECT_JOB, getTenantDb(other.tenantId), { runId });
    await jobByName(COLLECT_JOB)?.dropped?.({ ...ctx, code: 'account_not_open' });
    expect(await logOf(ws, runId)).toEqual(before);
    expect(await logOf(other, runId)).toEqual([]);
    await work('collect');
  }, 30_000);
});
