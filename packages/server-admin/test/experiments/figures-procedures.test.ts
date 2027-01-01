// `experiments.report` and `experiments.forecast` of the staff API (TAB2S08), over both homes. What the figures
// mean is told by report.test.ts and baseline.test.ts; here is what staff get of them, and what they leave.
import { AUDIT_LOG_SOURCE, getTenantDb, setDbRole } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  grantTenantFeature,
  purgeTenant,
  restoreProcessEnv,
  withConn,
} from '@erp/db/testing';
import { forecast } from '@erp/experiment-rules';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import { type TestRow, type TotalRow, tenantReportOf } from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  asTenantOwner,
  daysAgo,
  deleteIndexRows,
  endedAt,
  plantTest,
} from '../../../server/test/experiments/planted-tests.ts';
import { storedPlatformTest } from '../../../server/test/experiments/platform-tests.ts';
import { AHEAD } from '../../../server/test/experiments/report-as-verdict.ts';
import { standIns, useStandInKinds } from '../../../server/test/experiments/stand-in-kinds.ts';
import { reportOf } from '../../src/experiments/index.ts';
import type { AdminTestOptions } from '../../src/testing.ts';
import { adminTestApp, clearTasks, useOwnDatabase } from '../staff-tasks/beside.ts';
import { evenly, goal, iso, money } from './figure-stories/home.ts';
import { deleteFigures } from './figures-platform-home.ts';
import { LOOK, OPENED } from './staff-tools.ts';
import { testInput } from './stories/input.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
useOwnDatabase();
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** The record of a look: whether it fails, and in `order` when it was written and when a test was read. */
const look = vi.hoisted(() => ({ fails: false, order: [] as string[] }));
vi.mock('../../src/experiments/staff-read.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/experiments/staff-read.ts')>();
  return {
    ...real,
    noteStaffRead: async (...args: Parameters<typeof real.noteStaffRead>) => {
      // Late, as a database is: a read that does not wait for it comes first.
      await new Promise((resolve) => setTimeout(resolve, 30));
      if (look.fails) {
        look.order.push('failed');
        throw new Error('the record cannot be written');
      }
      await real.noteStaffRead(...args);
      look.order.push('record');
    },
  };
});
vi.mock('@erp/server/experiments', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/server/experiments')>();
  const noted = <A extends unknown[], T>(read: (...args: A) => T) => {
    return (...args: A): T => {
      look.order.push('read');
      return read(...args);
    };
  };
  return {
    ...real,
    readTenantTest: noted(real.readTenantTest),
    tenantBaselineOf: noted(real.tenantBaselineOf),
    tenantReportAndFigures: noted(real.tenantReportAndFigures),
  };
});

type Json = Record<string, unknown>;
type Figure = TotalRow & { currency: string | null };
interface Told {
  report: Json & { days: number; leads: Record<string, { lead: number }> };
  currency: string | null;
  figures: Figure[];
  sources: number;
}
type Total = Omit<TotalRow, 'stage'> & { stage?: number; source: string };

const HOMES = ['platform', 'tenant'] as const;
type Home = (typeof HOMES)[number];
const BOTH = ['report', 'forecast'] as const;
const RUN = newId().replaceAll('-', '');
const KINDS = { platform: standIns().platform.key, tenant: standIns().tenant.key };
/** A goal of this file alone: the baseline of the platform reads the ended tests of every file. */
const CHOSEN = goal(`chosen_${RUN}`, { baseline: 0.1 });
const DRAFT = { state: 'draft', startedAt: null, intakeUntil: null, rev: 1 } as const;
/** The one moment the ended tests are counted back from, so that their days divide evenly. */
const MOMENT = new Date();
const ago = (days: number) => daysAgo(days, MOMENT);

const session = (roleKey: string, staffId = newId()) => ({
  staffId,
  roleKey,
  secondFactor: true as const,
});
const appOf = (roleKey: string, more: Partial<AdminTestOptions> = {}) =>
  adminTestApp({ session: session(roleKey), reportError: () => {}, ...more });
const owner = appOf('owner');
type App = typeof owner;

async function ok<T = Json>(procedure: string, input: unknown, app: App = owner): Promise<T> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
  return data as T;
}
/** What a refusal says: its code, then its issues as `path code`. */
async function refused(procedure: string, input: unknown, app: App = owner): Promise<string[]> {
  const { status, data } = await app.call(`experiments.${procedure}`, input);
  expect(status, `${procedure} was not refused`).toBeGreaterThanOrEqual(400);
  const { code, data: more } = data as {
    code: string;
    data?: { issues?: { path: string; code: string }[] };
  };
  return [code, ...(more?.issues ?? []).map((i) => `${i.path} ${i.code}`)];
}

let undoKinds = (): void => {};
type Tenant = Awaited<ReturnType<typeof createTestTenant>>;
let mine: Tenant;
let other: Tenant;
const made: string[] = [];
const sql = <R extends Json = Json>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const refTo = (home: Home, testId: string) =>
  home === 'platform' ? { testId } : { testId, tenantId: mine.tenantId };

/** Stores a test as it is given, with its totals. */
async function plant(
  home: Home,
  over: Partial<TestRow>,
  totals: readonly Total[] = [],
  t: Tenant = mine,
): Promise<string> {
  const test = { ...evenly, kind: KINDS[home], goals: [CHOSEN], ...over };
  const id = newId();
  if (home === 'platform') {
    made.push(id);
    await storedPlatformTest({ ...test, id });
  } else {
    await plantTest(t, { ...test, id });
  }
  for (const { stage = 1, goal: key, version, source, n, sum, squares, hits } of totals) {
    const row = [id, key, stage, version, source, n, sum, squares, hits];
    const columns = 'test_id, goal, stage, version, source, n, sum, squares, hits';
    if (home === 'platform') {
      await sql(
        `insert into platform.experiment_totals (${columns})
         values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9)`,
        row,
      );
    } else {
      await asTenantOwner(
        t,
        `insert into tenant.experiment_totals (${columns}, tenant_id)
         values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid)`,
        [...row, t.tenantId],
      );
    }
  }
  return id;
}
/** `n` units of which `hits` chose. */
const chose = (version: 'a' | 'b', n: number, hits: number, source = 'units'): Total => ({
  ...{ goal: CHOSEN.key, version, source, n },
  ...{ sum: hits, squares: hits, hits },
});
/** Both totals of an amount: `hits` of `n` units paid `each`. */
const paid = (version: 'a' | 'b', n: number, hits: number, each: number, source: string) =>
  ['paid', 'paid:uncut'].map(
    (key): Total => ({
      ...{ goal: key, version, source, n, hits },
      ...{ sum: hits * each, squares: hits * each * each },
    }),
  );
const NO_UNITS = { sum: 0, squares: 0, hits: 0 };

beforeAll(async () => {
  undoKinds = useStandInKinds();
  mine = await createTestTenant();
  other = await createTestTenant();
  await grantTenantFeature(mine.tenantId, 'experiments.core');
  setDbRole('admin');
}, 60_000);
afterEach(() => {
  look.fails = false;
  look.order.length = 0;
});
afterAll(async () => {
  setDbRole('client');
  undoKinds();
  await deleteFigures(made);
  const tenants = [mine.tenantId, other.tenantId];
  await deleteIndexRows(tenants);
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

describe.each(HOMES)('a test of the home %s', (home) => {
  it('tells its report and its figures, summed over sources that are only counted', async () => {
    const goals = [money('paid'), goal('clicked', { role: 'guard', better: 'less' })];
    const testId = await plant(home, { goals }, [
      ...paid('a', 120, 60, 1_000, 'units'),
      ...paid('a', 80, 40, 1_000, `account ${RUN}`),
      ...paid('b', 200, 150, 1_000, `till ${RUN}`),
      { goal: 'paid:missing', version: 'a', source: 'units', n: 1, ...NO_UNITS },
      { goal: 'clicked', version: 'b', source: 'units', n: 9, sum: 2, squares: 2, hits: 2 },
    ]);
    const told = await ok<Told>('report', refTo(home, testId.toUpperCase()));

    const all = { stage: 1, currency: 'EUR' };
    const a = { ...all, version: 'a', n: 200, sum: 100_000, squares: 1e8, hits: 100 };
    const b = { ...all, version: 'b', n: 200, sum: 150_000, squares: 1.5e8, hits: 150 };
    const plain = { stage: 1, currency: null };
    expect(told.figures).toEqual([
      { goal: 'clicked', ...plain, version: 'b', n: 9, sum: 2, squares: 2, hits: 2 },
      { goal: 'paid', ...a },
      { goal: 'paid', ...b },
      { goal: 'paid:missing', ...plain, version: 'a', n: 1, ...NO_UNITS },
      { goal: 'paid:uncut', ...a },
      { goal: 'paid:uncut', ...b },
    ]);
    expect(told.sources).toBe(3);
    expect(JSON.stringify(told)).not.toContain(RUN);
    // 7.50 a unit against 5.00, in cents.
    expect(told.currency).toBe('EUR');
    expect(told.report.leads.b?.lead).toBeCloseTo(250, 6);
    expect(told.report).toMatchObject({
      state: 'running',
      outcome: null,
      units: { a: 200, b: 200 },
      missing: { paid: 1, clicked: 0 },
    });
    // Every member as the home works it out.
    const now = new Date();
    const want = await (home === 'platform'
      ? reportOf(testId, { now })
      : tenantReportOf(getTenantDb(mine.tenantId), testId, now));
    expect(told.report).toEqual({ ...want, days: expect.closeTo(want.days, 2) });
  });

  it('names the winner that the figures prove', async () => {
    const test = { goals: [goal('chosen_1d')] };
    const testId = await plant(
      home,
      test,
      AHEAD.map((row) => ({ ...row, source: 'account' })),
    );
    expect(await ok('report', refTo(home, testId))).toMatchObject({
      report: { verdict: 'winner', winner: 'b', drop: [], leadsDiffer: false, waitingFor: null },
      currency: null,
      sources: 1,
    });
  });

  it('an ended test answers as of its end, with the forecast of its start', async () => {
    const stored = { daysFor20: 40, daysFor50: null, codes: ['little_history'], at: iso(0) };
    const ended = { ...endedAt(iso(5)), forecast: stored };
    const testId = await plant(home, ended, [chose('a', 50, 10), chose('b', 50, 12)]);
    const told = await ok<Told>('report', refTo(home, testId));
    expect(told.report).toMatchObject({
      state: 'ended',
      outcome: 'stopped',
      winner: null,
      days: 5,
      units: { a: 50, b: 50 },
      waitingFor: null,
    });
    expect(told.figures).toHaveLength(2);
    expect(await ok('forecast', refTo(home, testId))).toEqual({ stored, now: null });
  });

  it('a test without figures says so', async () => {
    // Still open for units.
    for (const over of [{ intakeUntil: ago(-1) }, DRAFT]) {
      const testId = await plant(home, over);
      expect(await ok('report', refTo(home, testId))).toMatchObject({
        report: { verdict: 'too_early', leads: {}, units: { a: 0, b: 0 }, waitingFor: 'units' },
        figures: [],
        sources: 0,
      });
    }
    // Started without a forecast.
    const testId = await plant(home, {});
    expect(await ok('forecast', refTo(home, testId))).toEqual({ stored: null, now: null });
  });

  it('the forecast of a draft is worked out now, and is what its start stores', async () => {
    const goals = [goal(`draft_${RUN}`, { baseline: 0.1 })];
    const { testId } = await ok<{ testId: string }>('create', {
      ...testInput(KINDS[home], { goals }),
      ...(home === 'tenant' && { tenantId: mine.tenantId }),
    });
    made.push(testId);
    const ref = refTo(home, testId);
    const none = { daysFor20: null, daysFor50: null, codes: ['little_history'] };
    expect(await ok('forecast', ref)).toEqual({
      stored: null,
      now: { ...none, at: expect.any(String) },
    });

    // 20 of 100 chose, in 20 days with 200 units.
    const key = goals[0]?.key as string;
    const before = { ...endedAt(ago(10)), startedAt: ago(40), intakeUntil: ago(20), goals };
    const totals = [chose('a', 100, 20), chose('b', 100, 90)].map((t) => ({ ...t, goal: key }));
    await plant(home, before, totals);
    const want = forecast({
      goal: {
        measure: 'share',
        better: 'more',
        baseline: 0.1,
        tolerance: 0.1,
        uncutBaseline: null,
      },
      spread: 0.4,
      share: 0.1,
      unitsPerDay: 10,
      afterHours: 24,
      challengers: 1,
    });
    expect(want.daysFor50).toBeGreaterThan(1);
    const { stored, now } = await ok<{ stored: null; now: Json }>('forecast', ref);
    expect(stored).toBeNull();
    expect(now).toEqual({ ...want, codes: [], at: expect.any(String) });

    await ok('start', { ...ref, rev: 1 });
    expect(await ok('forecast', ref)).toEqual({
      stored: { ...now, at: expect.any(String) },
      now: null,
    });
  });

  it('what cannot be worked out is refused by its path, without the figure', async () => {
    // Units with the value 1 have as many squares.
    const wrong = await plant(home, {}, [
      chose('a', 9, 3),
      { ...chose('b', 777, 777), squares: 1 },
    ]);
    const path = 'stages[0].totals.b.squares';
    expect(await refused('report', refTo(home, wrong))).toEqual(['VALIDATION', `${path} figure`]);

    const unknown = await plant(home, { ...DRAFT, kind: 'nobody' });
    expect(await refused('forecast', refTo(home, unknown))).toEqual([
      'VALIDATION',
      'kind unknown_kind',
    ]);
    // The rules know no share of 2.
    const goals = [goal(`two_${RUN}`, { baseline: 2 })];
    const two = await plant(home, { ...DRAFT, goals });
    const ended = { ...endedAt(ago(10)), startedAt: ago(40), intakeUntil: ago(20), goals };
    await plant(home, ended, [{ ...chose('a', 100, 20), goal: `two_${RUN}` }]);
    expect(await refused('forecast', refTo(home, two))).toEqual([
      'VALIDATION',
      'goal.baseline figure',
    ]);
  });

  it('refuses a malformed id before the look, and knows no test of another home', async () => {
    const testId = await plant(home, {});
    for (const name of BOTH) {
      expect(await refused(name, refTo(home, 'x')), name).toEqual([
        'VALIDATION',
        'testId invalid_id',
      ]);
      expect(await refused(name, { testId, tenantId: 'x' }), name).toEqual([
        'VALIDATION',
        'tenantId invalid_id',
      ]);
      expect(await refused(name, { testId, tenantId: newId() }), name).toEqual(['NOT_FOUND']);
      expect(look.order).toEqual([]);
      expect(await refused(name, refTo(home, newId())), name).toEqual(['NOT_FOUND']);
      const strange = home === 'tenant' ? {} : { tenantId: mine.tenantId };
      expect(await refused(name, { testId, ...strange }), name).toEqual(['NOT_FOUND']);
      expect(await refused(name, { testId, tenantId: other.tenantId }), name).toEqual([
        'NOT_FOUND',
      ]);
      look.order.length = 0;
    }
  });

  it('a role without experiments.read gets neither, and nothing is looked at', async () => {
    const testId = await plant(home, {}, [chose('a', 9, 3)]);
    for (const held of [[], ['tenants.read', 'experiments.manage']] as const) {
      const app = appOf('someone', { rolePermissions: () => held });
      for (const name of BOTH) {
        expect(await refused(name, refTo(home, testId), app), name).toEqual(['FORBIDDEN']);
      }
    }
    expect(look.order).toEqual([]);
    // Support holds it.
    for (const name of BOTH) await ok(name, refTo(home, testId), appOf('support'));
  });
});

describe('the look at a tenant', () => {
  it("a tenant's figures are read in the tenant, after the record that staff looked", async () => {
    const staffId = newId();
    const app = appOf('support', { session: session('support', staffId) });
    const ref = refTo('tenant', await plant('tenant', DRAFT));
    await ok('report', ref, app);
    expect(look.order).toEqual(['record', 'read']);
    look.order.length = 0;
    await ok('forecast', ref, app);
    expect(look.order).toEqual(['record', 'read', 'read']);

    const target = `tenant:${mine.tenantId}`;
    expect(
      await sql(
        `select action, target, detail from platform.staff_audit
          where staff_id = $1::uuid and action not like 'staff_task.%'`,
        [staffId],
      ),
    ).toEqual([expect.objectContaining({ action: 'experiments.staff_read', target })]);
    expect(
      await getTenantDb(mine.tenantId, 'admin').read((tx) =>
        tx.query(
          `select action from ${AUDIT_LOG_SOURCE} a
            where tenant_id = $1::uuid and actor_staff_id = $2::uuid order by a.at, a.id`,
          [mine.tenantId, staffId],
        ),
      ),
      // The row of each request's staff task, and once a day, after the first, the record of the look.
    ).toEqual([{ action: OPENED }, { action: LOOK }, { action: OPENED }]);

    // A test of the platform is nobody's: no record.
    look.order.length = 0;
    await ok('report', { testId: await plant('platform', {}) });
    expect(look.order).toEqual([]);
  });

  it('a failing record answers nothing of the test', async () => {
    const name = `Name ${RUN}`;
    const ref = refTo('tenant', await plant('tenant', { ...DRAFT, name }, [chose('a', 9731, 3)]));
    look.fails = true;
    for (const procedure of BOTH) {
      const { status, data } = await owner.call(`experiments.${procedure}`, ref);
      expect(status, procedure).toBe(500);
      const said = JSON.stringify(data);
      for (const part of [RUN, ref.testId, '9731', 'draft', 'too_early', KINDS.tenant]) {
        expect(said, procedure).not.toContain(part);
      }
    }
    expect(look.order).toEqual(['failed', 'failed']);
  });
});

it("a mark planted in a tenant's test is in no platform row and no log line", async () => {
  const MARK = `mark${RUN}`;
  const [n, hits] = [9_081_726_354_455, 4_815_162_342_108];
  const versions = (['a', 'b'] as const).map((key) => ({
    ...{ key, ref: `${MARK} ${key}`, content: { headline: MARK } },
    ...{ droppedAt: null, dropCode: null },
  }));
  const over = { name: MARK, versions };
  const subject = (no: number) => ({ subject: `${MARK} ${no}` });
  const good = await plant('tenant', { ...over, ...subject(1) }, [
    chose('a', n, hits, MARK),
    chose('b', n, 5, MARK),
  ]);
  const draft = await plant('tenant', { ...over, ...subject(2), ...DRAFT }, [
    chose('a', n, hits, MARK),
  ]);
  const wrong = await plant('tenant', { ...over, ...subject(3) }, [
    { ...chose('a', n, hits, MARK), squares: 1 },
  ]);
  const unknown = await plant('tenant', { ...over, ...subject(4), ...DRAFT, kind: 'nobody' });

  const lines: string[] = [];
  const spies = (['debug', 'log', 'info', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(console, level).mockImplementation((...said) => void lines.push(said.join(' '))),
  );
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    lines.push(init.body);
    return new Response();
  });
  try {
    // As it is served: with its own way to report an error.
    const app = adminTestApp({ session: session('owner') });
    const told = await ok<Told>('report', refTo('tenant', good), app);
    expect(told.figures[0]).toMatchObject({ n, sum: hits });
    await ok('forecast', refTo('tenant', good), app);
    await ok('report', refTo('tenant', draft), app);
    await ok('forecast', refTo('tenant', draft), app);
    await refused('report', refTo('tenant', wrong), app);
    await refused('forecast', refTo('tenant', unknown), app);
    look.fails = true;
    for (const name of BOTH) await refused(name, refTo('tenant', good), app);
    await settleReports();
  } finally {
    for (const spy of spies) spy.mockRestore();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
  // The two failures were told, so a line would have been seen: by the runner, which leaves out what
  // the error says.
  for (const name of BOTH) {
    expect(lines.join('\n')).toContain(`staff task: experiments.${name} failed`);
  }
  expect(lines.join('\n')).not.toContain('the record cannot be written');
  // The tasks held the answers until now.
  await clearTasks();

  const secrets = [MARK, String(n), String(hits)];
  for (const secret of secrets) expect(lines.join('\n')).not.toContain(secret);
  const tables = await sql<{ name: string }>(
    `select format('%I.%I', table_schema, table_name) as name from information_schema.tables
      where table_schema in ('platform', 'staff') and table_type = 'BASE TABLE'`,
  );
  expect(tables.map(({ name }) => name)).toContain('platform.staff_audit');
  const like = secrets.map((secret) => `%${secret}%`);
  const found: string[] = [];
  for (const { name } of tables) {
    const rows = await sql(`select 1 from ${name} t where t::text like any($1::text[]) limit 1`, [
      like,
    ]);
    if (rows.length > 0) found.push(name);
  }
  expect(found).toEqual([]);
}, 60_000);
