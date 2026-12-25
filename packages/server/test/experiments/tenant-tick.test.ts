// The hourly job for a tenant's own tests (TAB1S08): the one query of a tenant with nothing to do,
// the index rows written again in one run, old units in slices, and a step that fails.
import { commitChange, getTenantDb, platformApi, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, tenantDatabases } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import {
  EXPERIMENTS_TENANT_TICK_JOB,
  purgeTenantUnits,
  readTenantTest,
  registerExperimentsTenantTickJob,
  TENANT_TICK_STEPS,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resendIndexStep } from '../../src/experiments/steps/resend-index.ts';
import { tenantTick } from '../../src/experiments/tenant-tick.ts';
import { registerServerJobs } from '../../src/index.ts';
import { dbFaults } from './faulty-db.ts';
import {
  asTenantOwner,
  copyTest,
  daysAgo,
  deleteIndexRows,
  endedAt,
  indexOf,
  plantIndexRow,
  plantTest,
  plantUnits,
  unitCounts,
} from './planted-tests.ts';

vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('./faulty-db.ts');
  return faultyDb(await importOriginal<typeof import('@erp/db')>());
});

const realPut = platformApi().experiment_index_put;
const tenants: TestTenant[] = [];
let t: TestTenant;
let other: TestTenant;
/** The tests whose index row was sent, in order. */
let sent: string[] = [];

beforeAll(async () => {
  other = await createTestTenant({ database: tenantDatabases().at(-1)?.id });
  tenants.push(other);
});
beforeEach(async () => {
  t = await createTestTenant();
  tenants.push(t);
  sent = [];
  dbFaults.indexPut = (...row) => {
    sent.push(row[1]);
    return realPut(...row);
  };
});
afterEach(() => {
  dbFaults.indexPut = null;
});
afterAll(async () => {
  const ids = tenants.map(({ tenantId }) => tenantId);
  await deleteIndexRows(ids);
  for (const id of ids) await purgeTenant(id);
});

/** The context of one run as the runner gives it, and the statements its reads made. */
function context(over: Partial<JobContext> = {}): { ctx: JobContext; statements: string[] } {
  const { tenantId } = t;
  const db = getTenantDb(tenantId);
  const statements: string[] = [];
  const ctx: JobContext = {
    job: EXPERIMENTS_TENANT_TICK_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: {
      tenantId,
      read: (fn) =>
        db.read((tx) =>
          fn({
            ...tx,
            query: (text, params) => {
              statements.push(text);
              return tx.query(text, params);
            },
          }),
        ),
    },
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${EXPERIMENTS_TENANT_TICK_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
    ...over,
  };
  return { ctx, statements };
}

const purges = (tenant: TestTenant) =>
  asTenantOwner<{ detail: { deleted: number } }>(
    tenant,
    `select detail from (
       select id, detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'experiments.purge_units'
       union all select id, detail from tenant.audit_log_v2
        where tenant_id = $1::uuid and action = 'experiments.purge_units') a order by id`,
    [tenant.tenantId],
  ).then((rows) => rows.map(({ detail }) => detail.deleted));

describe('the job', () => {
  it('is one of the server, hourly, on the queue automation, for tenants with the feature', () => {
    resetJobs();
    registerServerJobs();
    registerExperimentsTenantTickJob();
    expect(jobByName(EXPERIMENTS_TENANT_TICK_JOB)).toMatchObject({
      queue: 'automation',
      feature: 'experiments.core',
    });
    expect(registeredSchedules().filter((s) => s.name === EXPERIMENTS_TENANT_TICK_JOB)).toEqual([
      expect.objectContaining({ everySeconds: 3_600 }),
    ]);
    resetJobs();
    expect(TENANT_TICK_STEPS.map(({ name }) => name)).toEqual(['resend-index', 'purge-units']);
  });

  it('makes one query for a tenant without a test, and one when no test needs a step', async () => {
    const empty = context();
    expect(await tenantTick(empty.ctx)).toBeUndefined();
    expect(empty.statements).toHaveLength(1);

    // One that ended long ago and has no unit, and a draft of last year.
    await plantTest(t, endedAt(daysAgo(100)));
    await plantTest(t, {
      state: 'draft',
      startedAt: null,
      intakeUntil: null,
      updatedAt: daysAgo(300),
    });
    const idle = context();
    expect(await tenantTick(idle.ctx)).toBeUndefined();
    expect(idle.statements).toHaveLength(1);
    expect(sent).toEqual([]);
  });

  it('runs the next step after one that fails, and then fails itself', async () => {
    await plantTest(t);
    const ran: string[] = [];
    const step = (name: string, error?: Error) => ({
      name,
      run: async () => {
        ran.push(name);
        if (error) throw error;
        return { again: true };
      },
    });
    const steps = [step('one', new Error('one failed')), step('two')];
    await expect(tenantTick(context().ctx, { steps })).rejects.toThrow('one failed');
    expect(ran).toEqual(['one', 'two']);
    expect(await tenantTick(context().ctx, { steps: [step('three')] })).toEqual({
      again: { afterSeconds: 1 },
    });
    // A run whose time is up begins no step.
    const { ctx } = context({ signal: AbortSignal.abort() });
    await tenantTick(ctx, { steps: [step('four')] });
    expect(ran).toEqual(['one', 'two', 'three']);
  });
});

describe('resend-index', () => {
  it('sends 1,100 index rows in one run, which then ends', async () => {
    const first = await plantTest(t, endedAt(daysAgo(2)));
    await copyTest(t, first, 1_099);
    expect(await tenantTick(context().ctx)).toBeUndefined();
    const rows = Object.values(await indexOf(t.tenantId));
    expect(rows).toHaveLength(1_100);
    expect(rows.every(({ state, rev }) => state === 'ended' && rev === 3)).toBe(true);
    expect(sent).toHaveLength(1_100);
  });

  it('puts rows right that are missing or behind, of open tests and of those moved in 31 days', async () => {
    const open = await plantTest(t, { updatedAt: daysAgo(90) });
    const moved = await plantTest(t, endedAt(daysAgo(30.9)));
    const long = await plantTest(t, endedAt(daysAgo(31.1)));
    await plantIndexRow(t.tenantId, open, 'draft');
    await plantIndexRow(t.tenantId, long, 'running', 2);
    const theirs = await plantTest(other);
    expect(await tenantTick(context().ctx)).toBeUndefined();
    expect(await indexOf(t.tenantId)).toEqual({
      [open]: { state: 'running', outcome: null, rev: 2 },
      [moved]: { state: 'ended', outcome: 'stopped', rev: 3 },
      [long]: { state: 'running', outcome: null, rev: 2 },
    });
    expect(await indexOf(other.tenantId)).not.toHaveProperty(theirs);
  });

  it('sends the open tests first, and ends in the middle of a page when its time is up', async () => {
    const ended = await plantTest(t, endedAt(daysAgo(1)));
    await copyTest(t, ended, 20);
    // The newest id, so the last in the order of the ids.
    const open = await plantTest(t, { id: 'ffffffff-ffff-7fff-bfff-ffffffffffff' });
    const { ctx } = context();
    dbFaults.indexPut = async (_tenant, id) => {
      sent.push(id);
      await new Promise((r) => setTimeout(r, 60));
      return true;
    };
    expect(await resendIndexStep({ forMs: 150 }).run(ctx, new Date())).toEqual({ again: false });
    expect(sent[0]).toBe(open);
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.length).toBeLessThan(6);
  });

  it('ends when the signal of the run does', async () => {
    await copyTest(t, await plantTest(t, endedAt(daysAgo(1))), 20);
    const run = new AbortController();
    dbFaults.indexPut = async (_tenant, id) => {
      sent.push(id);
      if (sent.length === 3) run.abort();
      return true;
    };
    const { ctx } = context({ signal: run.signal });
    expect(await resendIndexStep().run(ctx, new Date())).toEqual({ again: false });
    expect(sent).toHaveLength(3);
  });

  it('a platform that is away does not keep the old units', async () => {
    const old = await plantTest(t, endedAt(daysAgo(31)));
    await plantTest(t);
    await plantUnits(t, old);
    dbFaults.indexPut = async () => {
      throw new Error('the platform is away');
    };
    await expect(tenantTick(context().ctx)).rejects.toThrow('the platform is away');
    expect(await unitCounts(t)).toEqual({});
  });
});

describe('purge-units', () => {
  it('deletes the units of a test that ended 31 days ago, not of 29, nor of an open one', async () => {
    const now = new Date();
    const [old, recent] = [
      await plantTest(t, endedAt(daysAgo(31, now))),
      await plantTest(t, endedAt(daysAgo(29, now))),
    ];
    const edge = await plantTest(t, endedAt(daysAgo(30, now)));
    const open = await plantTest(t, { startedAt: daysAgo(50, now) });
    const theirs = await plantTest(other, { ...endedAt(daysAgo(31, now)), id: old });
    for (const id of [old, recent, edge, open]) await plantUnits(t, id, 3);
    await plantUnits(other, theirs, 3);

    expect(await tenantTick(context().ctx, { now })).toBeUndefined();
    expect(await unitCounts(t)).toEqual({ [recent]: 3, [edge]: 3, [open]: 3 });
    expect(await unitCounts(other)).toMatchObject({ [theirs]: 3 });
    expect(await purges(t)).toEqual([3]);

    // The test and its events stay, and a run without old units writes no change.
    expect(await readTenantTest(getTenantDb(t.tenantId), old)).toMatchObject({ state: 'ended' });
    const events = await asTenantOwner(
      t,
      'select 1 from tenant.experiment_events where tenant_id = $1::uuid and test_id = $2::uuid',
      [t.tenantId, old],
    );
    expect(events).toHaveLength(1);
    await tenantTick(context().ctx, { now });
    expect(await purges(t)).toEqual([3]);
  });

  it('deletes 5,001 in two runs, the oldest test first, also when the first is killed after its slice', async () => {
    const older = await plantTest(t, endedAt(daysAgo(60)));
    const newer = await plantTest(t, endedAt(daysAgo(40)));
    await plantUnits(t, newer, 2_000);
    await plantUnits(t, older, 3_001);
    // The process dies once the change is committed.
    const { ctx } = context();
    const dying: JobContext['commit'] = async (change) => {
      await ctx.commit(change);
      throw new Error('killed');
    };
    await expect(purgeTenantUnits(ctx.db, dying, new Date())).rejects.toThrow('killed');
    expect(await unitCounts(t)).toEqual({ [newer]: 1 });

    expect(await tenantTick(context().ctx)).toBeUndefined();
    expect(await unitCounts(t)).toEqual({});
    expect(await purges(t)).toEqual([5_000, 1]);
  });

  it('asks to be run again after a full slice', async () => {
    await plantUnits(t, await plantTest(t, endedAt(daysAgo(60))), 5_001);
    expect(await tenantTick(context().ctx)).toEqual({ again: { afterSeconds: 1 } });
    expect(await tenantTick(context().ctx)).toBeUndefined();
    expect(await unitCounts(t)).toEqual({});
  });

  it('goes on after 100 tests with a few units each', async () => {
    const old = await plantTest(t, endedAt(daysAgo(60)));
    await copyTest(t, old, 100);
    await asTenantOwner(
      t,
      `insert into tenant.experiment_units (tenant_id, test_id, unit, version, stage, share, seen_at)
       select tenant_id, id, 'visitor:1', 'a', 1, 5000, now() from tenant.experiments
        where tenant_id = $1::uuid`,
      [t.tenantId],
    );
    expect(await tenantTick(context().ctx)).toEqual({ again: { afterSeconds: 1 } });
    expect(await tenantTick(context().ctx)).toBeUndefined();
    expect(await unitCounts(t)).toEqual({});
    expect(await purges(t)).toEqual([100, 1]);
  });

  it('a change that fails deletes nothing', async () => {
    const old = await plantTest(t, endedAt(daysAgo(60)));
    await plantUnits(t, old, 2);
    const { ctx } = context();
    const failing: JobContext['commit'] = (change) =>
      ctx.commit({
        ...change,
        events: () => {
          throw new Error('killed');
        },
      });
    await expect(purgeTenantUnits(ctx.db, failing, new Date())).rejects.toThrow('killed');
    expect(await unitCounts(t)).toEqual({ [old]: 2 });
  });
});
