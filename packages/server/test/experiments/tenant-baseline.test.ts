// What is normal for a goal of a tenant's own test (TAB2S06b): read from the totals of the tenant's
// ended tests, and the forecast a start stores. `pnpm test:split` runs it with the platform and the
// tenants in databases of their own.
import { type Actor, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, tenantDatabases } from '@erp/db/testing';
import { forecast } from '@erp/experiment-rules';
import type { TestInput } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  createTenantTest,
  readTenantTest,
  startTenantTest,
  type TestRow,
  tenantBaselineOf,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { goal, testInput, version } from '../../../server-admin/test/experiments/stories/input.ts';
import { measuredKinds, useMeasuredKinds } from './measured-kinds.ts';
import { asTenantOwner, daysAgo, deleteIndexRows, endedAt, plantTest } from './planted-tests.ts';
import { standIns, useStandInKinds } from './stand-in-kinds.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const KIND = standIns().tenant.key;
const STAFF: Actor = { userId: null, staffId: newId(), requestId: 'tenant-baseline' };
/** The key of the kind's own winner goal. */
const CHOSEN = goal('chosen_1d', { afterHours: 24 });
const ORDER = goal('order_value', {
  measure: 'amount',
  afterHours: 48,
  baseline: 500,
  capMinor: 2000,
  uncutCapMinor: 2000,
  uncutBaseline: 500,
  currency: 'EUR',
});

interface Tenant extends TestTenant {
  db: TenantDb;
}
const tenants: Tenant[] = [];
async function newTenant(database = 'main'): Promise<Tenant> {
  const t = await createTestTenant({ database });
  const tenant = { ...t, db: getTenantDb(t.tenantId) };
  tenants.push(tenant);
  return tenant;
}
let a: Tenant;
let far: Tenant;
let undoKinds: () => void;
const reports: string[] = [];

/**
 * The one moment the planted tests are counted back from. A clock read for each of their times puts a
 * millisecond between them, the days no longer divide evenly and the forecast needs a day more.
 */
const MOMENT = new Date();
const ago = (days: number) => daysAgo(days, MOMENT);

type Total = [goal: string, version: string, n: number, sum: number, squares: number, hits: number];
async function plant(t: Tenant, over: Partial<TestRow>, totals: readonly Total[]): Promise<void> {
  const id = await plantTest(t, { goals: [CHOSEN], ...over });
  for (const total of totals) {
    await asTenantOwner(
      t,
      `insert into tenant.experiment_totals
         (tenant_id, test_id, goal, stage, version, source, n, sum, squares, hits)
       values ($1::uuid, $2::uuid, $3, 1, $4, 'units', $5, $6, $7, $8)`,
      [t.tenantId, id, ...total],
    );
  }
}

beforeAll(async () => {
  const undo = [useStandInKinds(), useMeasuredKinds()];
  undoKinds = () => {
    for (const close of undo) close();
  };
  a = await newTenant();
  far = await newTenant(tenantDatabases().at(-1)?.id);
  for (const [t, times] of [
    [a, 1],
    [far, 9],
  ] as const) {
    const over = { ...endedAt(ago(10)), startedAt: ago(40), intakeUntil: ago(20) };
    // 20 of 100 chose, in 20 days with 200 units; the other tenant has nine times as many units.
    await plant(t, over, [
      ['chosen_1d', 'a', 100 * times, 20 * times, 20 * times, 20 * times],
      ['chosen_1d', 'b', 100 * times, 90 * times, 90 * times, 90 * times],
      ['chosen_1d:missing', 'a', 7, 0, 0, 0],
    ]);
    // 100 units, 25 of them 2000, in 20 days with 200 units.
    await plant(t, { ...over, goals: [ORDER] }, [
      ['order_value', 'a', 100 * times, 50_000 * times, 100_000_000 * times, 25 * times],
      ['order_value', 'c', 100 * times, 1, 1, 1],
    ]);
  }
  const loud: Total[] = [['chosen_1d', 'a', 900, 900, 900, 900]];
  await plant(a, { ...endedAt(ago(181)), startedAt: ago(200) }, loud);
  await plant(a, {}, loud);
  await plant(a, { ...endedAt(ago(10)), kind: 'standin.tenant.no_gate' }, loud);
});
beforeEach(() => {
  reports.length = 0;
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reports.push(init.body);
    return new Response();
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  undoKinds();
  await deleteIndexRows(tenants.map((t) => t.tenantId));
  for (const t of tenants) await purgeTenant(t.tenantId);
});

const draft = async (over: Partial<TestInput>): Promise<string> =>
  (await createTenantTest(a.db, STAFF, testInput(KIND, over))).testId;

describe('the baseline of a tenant', () => {
  it('reads version a of its own ended tests, for the winner goal of the kind', async () => {
    // A share of 0.2: the spread is √(0.2 − 0.04).
    const want = {
      n: 100,
      mean: 0.2,
      spread: expect.closeTo(0.4, 8),
      hitShare: 0.2,
      capMinor: null,
      uncutCapMinor: null,
      uncutBaseline: null,
      unitsPerDay: expect.closeTo(10, 4),
      littleHistory: false,
    };
    expect(await tenantBaselineOf(a.db, KIND, 'any', { now: MOMENT })).toEqual(want);
    expect(await tenantBaselineOf(far.db, KIND, 'any', { now: MOMENT })).toEqual({
      ...want,
      n: 900,
      unitsPerDay: expect.closeTo(90, 4),
    });
  });

  it('units whose result was not due at the end make no day, where the engine measures', async () => {
    // Stopped after 20 days, a result after 14: the engine measured the units of the first 6 days.
    // Totals that are handed in say nothing of that, so there all 20 days count.
    const late = goal('late_14d');
    const over = {
      ...endedAt(ago(10)),
      startedAt: ago(30),
      intakeUntil: ago(-30),
      goals: [late],
    };
    const measured = measuredKinds().tenant.key;
    for (const kind of [KIND, measured]) {
      await plant(a, { ...over, kind }, [['late_14d', 'a', 60, 6, 6, 6]]);
    }
    const perDay = async (kind: string) =>
      (await tenantBaselineOf(a.db, kind, 'any', { now: MOMENT, goal: late })).unitsPerDay;
    expect(await perDay(measured)).toBeCloseTo(10, 4);
    expect(await perDay(KIND)).toBeCloseTo(3, 4);
  });

  it('is zero without a test that ended, and refuses a kind of the platform', async () => {
    const now = new Date(ago(300));
    expect(await tenantBaselineOf(a.db, KIND, 'any', { now })).toMatchObject({
      n: 0,
      mean: 0,
      unitsPerDay: 0,
      littleHistory: true,
    });
    const platform = standIns().platform.key;
    await expect(tenantBaselineOf(a.db, platform, 'any', { now })).rejects.toMatchObject({
      code: 'wrong_home',
    });
  });
});

describe('the forecast of a start', () => {
  it('the stored forecast knows hitShare and challengers', async () => {
    const id = await draft({
      versions: [version('first'), version('second'), version('third')],
      shares: { a: 5000, b: 3000, c: 2000 },
      goals: [ORDER],
    });
    const now = new Date();
    await startTenantTest(a.db, STAFF, id, { rev: 1, now });
    const want = forecast({
      goal: {
        measure: 'amount',
        better: 'more',
        baseline: 500,
        tolerance: 0.1,
        uncutBaseline: 500,
      },
      spread: Math.sqrt(750_000),
      share: 2 / 7,
      unitsPerDay: 7,
      afterHours: 48,
      hitShare: 0.25,
      challengers: 2,
    });
    const row = await readTenantTest(a.db, id);
    expect(row).toMatchObject({ state: 'running', rev: 2 });
    expect(row?.forecast).toEqual({ ...want, codes: [], at: now.toISOString() });
    await settleReports();
    expect(reports).toEqual([]);
  });

  it('a start whose forecast fails still starts, and the failure is reported', async () => {
    const id = await draft({ goals: [ORDER] });
    const read = a.db.read.bind(a.db);
    // The first read is that of the draft, the second that of the totals.
    vi.spyOn(a.db, 'read')
      .mockImplementationOnce(read)
      .mockImplementationOnce(() => read((tx) => tx.query('select 1 / 0')) as Promise<never>);
    await startTenantTest(a.db, STAFF, id, { rev: 1 });
    vi.restoreAllMocks();
    expect(await readTenantTest(a.db, id)).toMatchObject({ state: 'running', forecast: null });
    await settleReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('has no forecast (22012)');
  });

  it('a goal key that cannot be measured is refused at the start with its path', async () => {
    const id = await draft({ goals: [ORDER, goal('a:b', { role: 'shown' })] });
    await expect(startTenantTest(a.db, STAFF, id, { rev: 1 })).rejects.toMatchObject({
      name: 'ExperimentError',
      code: 'invalid',
      issues: [{ path: 'goals[1].key', code: 'format' }],
    });
    expect(await readTenantTest(a.db, id)).toMatchObject({ state: 'draft', rev: 1 });
  });
});
