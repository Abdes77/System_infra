// The first test of a kind (TAB4S03d), over both homes on the real database: what the kind measured
// before any test lets it start, only where the ended tests say too little, whole or not at all, and
// never more than the days of the forecast. The cases that ask go through the runner, in 2014; the
// signups lie in 1993.
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  authDb,
  getTenantDb,
  OUTBOX_SOURCE,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { verdictOf } from '@erp/experiment-rules';
import type { Goal, TestInput } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import { modelHooks } from '@erp/server/adapters';
import {
  type BaselineFigures,
  createTenantTest,
  figuresOfTotals,
  forecastOf,
  measureRevenue,
  type PastWindow,
  type Proposer,
  pastWindow,
  putTenantTotals,
  readTenantTest,
  revenueGoal,
  startTenantTest,
  stopTenantTest,
  type TestKind,
  type TestReport,
  type TestRow,
  type TotalRow,
  tenantFiguresOf,
  tenantFiguresStep,
  tenantReportOf,
  verdictInputOf,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { tenantTick } from '../../../../server/src/experiments/tenant-tick.ts';
import { jobContext } from '../../../../server/test/experiments/job-context.ts';
import { asTenantOwner } from '../../../../server/test/experiments/planted-tests.ts';
import { dueUnitsStep, verdictsStep } from '../../../src/experiments/figures.ts';
import {
  baselineOf,
  createPlatformTest,
  experimentsPart,
  figuresOf,
  forecastAhead,
  putPlatformTotals,
  readPlatformTest,
  reportOf,
  runProposalTick,
  startPlatformTest,
  stopPlatformTest,
} from '../../../src/experiments/index.ts';
import type { Proposal } from '../../../src/experiments/propose/home.ts';
import { NEW_VERSION_SHARE, worthStarting } from '../../../src/experiments/propose/worth.ts';
import { adminTestApp } from '../../../src/testing.ts';
import { holdOldRows } from '../../revenue/old-rows.ts';
import { goal, money } from '../figure-stories/home.ts';
import { deleteFigures } from '../figures-platform-home.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import {
  chose,
  endedBefore,
  homeAt,
  newKind,
  passAt,
  plantEnded,
  removeCursors,
  removeEndedTests,
  removeKinds,
  type Where,
  wordsProposer,
} from './ended-tests.ts';
import { type PastAnswer, pastOf, withPast } from './past.ts';
import { answering, barrier, DAY, newTenant, removeTenants, TESTS } from './tenant-support.ts';

/** Answers in place of what reads the usual figures of either home. */
const seam = vi.hoisted(() => ({ figures: null as (() => Promise<BaselineFigures>) | null }));
vi.mock('../../../src/experiments/baseline.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../src/experiments/baseline.ts')>();
  return {
    ...real,
    baselineOf: (...args: Parameters<typeof real.baselineOf>) =>
      seam.figures ? seam.figures() : real.baselineOf(...args),
  };
});
vi.mock('@erp/server/experiments', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/server/experiments')>();
  return {
    ...real,
    tenantBaselineOf: (...args: Parameters<typeof real.tenantBaselineOf>) =>
      seam.figures ? seam.figures() : real.tenantBaselineOf(...args),
  };
});

type Past = NonNullable<Proposer['past']>;
const HOMES = ['platform', 'tenant'] as const;
type Scope = (typeof HOMES)[number];
const NOW = new Date();
const RUN = newId();
const prefix = `tab4-first-${RUN}`;
const EIGHTY = { a: 10_000 - NEW_VERSION_SHARE, b: NEW_VERSION_SHARE };
const NO_FORECAST = { state: 'too_few', codes: ['no_forecast'] };

let mine: TestTenant;
let release: (() => Promise<void>) | undefined;
const tests: string[] = [];
/** What reached the error reports. */
const reports: string[] = [];
beforeAll(async () => {
  release = await holdAiSettings();
  mine = await newTenant(TESTS);
}, 600_000);
beforeEach(() => {
  reports.length = 0;
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reports.push(init.body);
    return new Response();
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await settleReports();
  seam.figures = null;
  modelHooks.languageModel = null;
  await deleteFigures(tests.splice(0));
  await removeKinds();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await removeEndedTests();
  await removeCursors(prefix);
  await removeTenants();
  await release?.();
});

const logged = () =>
  [vi.mocked(console.log), vi.mocked(console.error)].flatMap(({ mock }) => mock.calls.flat());

/** A kind with these past figures, and how often it was asked for them. */
function kindWith(scope: Scope, answer: PastAnswer | Past, over: Partial<TestKind> = {}) {
  const propose = withPast(wordsProposer(), answer);
  const past = vi.fn(propose.past as Past);
  return { kind: newKind(scope, { ...over, propose: { ...propose, past } }), past };
}
const worthAt = (where: Where, kind: TestKind, now = NOW) =>
  worthStarting(homeAt(where), kind, 's', NEW_VERSION_SHARE, now);

let cases = 0;
/** A home nobody asked for yet, and a time of its own. */
async function fresh(scope: Scope): Promise<{ where: Where; now: Date }> {
  const now = new Date(Date.UTC(2014, cases, 3, 12));
  cases += 1;
  return { where: scope === 'tenant' ? await newTenant(TESTS) : null, now };
}
/** One pass that asks about `s`; answers the request and the row. */
async function ask(where: Where, kind: TestKind, now: Date) {
  const model = answering();
  const pass = await runProposalTick(passAt(where, now, `${prefix}-${cases}`));
  expect(pass).toMatchObject({ failed: 0, entered: 1, asked: { scope: kind.scope } });
  const [row, ...more] = await homeAt(where).of(kind.key, 's');
  expect(more).toEqual([]);
  const { prompt, tools } = model.doGenerateCalls[0] ?? {};
  return { row: row as Proposal, request: JSON.stringify({ prompt, tools }) };
}

/** The days by one source alone. */
const daysBy = (goal: Goal, figures: BaselineFigures) => {
  const { daysFor20, daysFor50 } = forecastOf(goal, figures, EIGHTY, NOW);
  return { daysFor20, daysFor50 };
};
const day = (now: Date, days: number) => new Date(now.getTime() + days * DAY);
const goalOf = (kind: TestKind) => kind.goals('s')[0] as Goal;

/** What two in five do, so that 50 ended units give a forecast within a year. */
const OFTEN: Goal = goal('chosen_1d', { afterHours: 24, baseline: 0.4 });

describe.each(HOMES)('the first test of a kind of the home %s', (scope) => {
  const where = (): Where => (scope === 'tenant' ? mine : null);

  it('stays `written` with good past figures, and staff read what its days rest on', async () => {
    const { where, now } = await fresh(scope);
    const { kind, past } = kindWith(scope, 'good');
    const { row, request } = await ask(where, kind, now);
    const figures = figuresOfTotals({ n: 4_000, sum: 400, squares: 400, hits: 400 }, 200);
    const days = daysBy(goalOf(kind), figures);
    const forecast = { ...days, codes: [], at: now.toISOString(), basis: 'past' };
    expect(row).toMatchObject({ state: 'written', codes: [] });
    expect(row.forecast).toEqual(forecast);
    expect(request).toContain(`50 percent shows: about ${days.daysFor50} days`);
    // Before the question and after the answer, each time with its own window.
    expect(past).toHaveBeenCalledTimes(2);
    expect(past.mock.calls[0]).toEqual([
      expect.objectContaining({ scope }),
      's',
      goalOf(kind),
      pastWindow(goalOf(kind), now),
    ]);

    // The pass of a day later asks again, and writes nothing that is the same.
    await runProposalTick(passAt(where, day(now, 1), `${prefix}-${cases}`));
    expect(past).toHaveBeenCalledTimes(3);
    expect(await homeAt(where).get(row.id)).toEqual(row);

    const session = { staffId: newId(), roleKey: 'owner', secondFactor: true as const };
    const app = adminTestApp({ session, reportError: () => {} });
    const { data } = await app.call('experiments.proposals.list', {
      kind: kind.key,
      ...(where ? { tenantId: where.tenantId } : {}),
    });
    expect(data).toMatchObject({ rows: [{ id: row.id, basis: 'past', forecast }] });
    expect(reports).toEqual([]);
  });

  it('is `too_few` without the function', async () => {
    const { where, now } = await fresh(scope);
    const { row, request } = await ask(where, newKind(scope), now);
    expect(row).toMatchObject({ ...NO_FORECAST, forecast: { daysFor50: null, basis: 'tests' } });
    expect(request).toContain('Not known.');
  });

  it.each<PastAnswer>(['absent', 'stale', 'zero', 'few', 'fewer', 'malformed', 'failed', 'slow'])(
    'is `too_few` when they are %s',
    async (code) => {
      const { where, now } = await fresh(scope);
      const { kind, past } = kindWith(scope, code);
      if (code === 'fewer') {
        // Ended tests that have as many and still too few cannot be, unless their border moves.
        const usual = figuresOfTotals({ n: 50, sum: 5, squares: 5, hits: 5 }, 5);
        seam.figures = async () => ({ ...usual, littleHistory: true });
      }
      const { row, request } = await ask(where, kind, now);
      expect(row).toMatchObject({ ...NO_FORECAST, forecast: { basis: 'tests' } });
      expect(row.versions).toHaveLength(2);
      expect(request).toContain('Not known.');
      expect(past).toHaveBeenCalledTimes(2);
      await settleReports();
      const isFault = ['malformed', 'failed', 'slow'].includes(code);
      expect(reports).toHaveLength(isFault ? 1 : 0);
      if (isFault) expect(reports[0]).toContain(`\\"${kind.key}\\" are left out: ${code}`);
    },
    30_000,
  );

  it('uses one source, whole: ended tests from 50 units on, else the kind’s', async () => {
    const goals = () => [OFTEN];
    for (const ended of [0, 49, 50]) {
      for (const n of [0, 40, 500]) {
        // Every member differs: of the ended tests two in five did it, before them every second one.
        const { kind, past } = kindWith(
          scope,
          async (_read, _subject, goal, window) => pastOf(goal, window, { n, mean: 0.5 }),
          { goals, maxDays: 365 },
        );
        const hits = Math.round((ended * 2) / 5);
        if (ended > 0) {
          const totals = [chose('a', ended, hits), chose('b', ended, hits)];
          await plantEnded(where(), kind, endedBefore(NOW, 10), totals);
        }
        const share = (units: number, did: number, aDay: number) =>
          figuresOfTotals({ n: units, sum: did, squares: did, hits: did }, aDay);
        const isPast = ended < 50 && n === 500;
        const source = isPast ? share(500, 250, 25) : share(ended, hits, ended / 10);
        // The mean of the kind needs fewer days than its goal, so these are the days of its goal.
        const { forecast, ...worth } = await worthAt(where(), kind);
        expect(worth).toMatchObject({
          go: isPast || ended === 50,
          basis: isPast ? 'past' : 'tests',
          n: source.n,
          littleHistory: source.littleHistory,
        });
        const { at: _at, ...got } = forecast ?? {};
        expect(got).toEqual({
          ...daysBy(goalOf(kind), source),
          codes: source.littleHistory ? ['little_history'] : [],
        });
        expect(past).toHaveBeenCalledTimes(ended === 50 ? 0 : 1);
      }
    }
    expect(reports).toEqual([]);
  });

  it('uses the kind’s after a test that showed nothing', async () => {
    const { kind } = kindWith(
      scope,
      async (_read, _subject, goal, window) => pastOf(goal, window, { n: 500 }),
      { maxDays: 365 },
    );
    await plantEnded(where(), kind, endedBefore(NOW, 10), [chose('a', 10, 0), chose('b', 10, 0)]);
    const worth = await worthAt(where(), kind);
    expect(worth).toMatchObject({ go: true, basis: 'past', n: 500, littleHistory: false });
  });

  it('takes the longer time when its goal expects another mean than is normal', async () => {
    const goal = goalOf(newKind(scope));
    const window = pastWindow(goal, NOW) as PastWindow;
    const worthOf = async (baseline: number, mean: number) => {
      const goals = () => [{ ...goal, baseline }];
      const { kind } = kindWith(
        scope,
        async (_read, _subject, asked, at) => pastOf(asked, at, { mean }),
        { goals },
      );
      const { hits } = pastOf(goal, window, { mean });
      const figures = figuresOfTotals({ n: 4_000, sum: hits, squares: hits, hits }, 200);
      const alone = daysBy({ ...goal, baseline }, figures).daysFor50 as number;
      return { worth: await worthAt(where(), kind), alone, most: kind.maxDays };
    };
    // Ten times what is normal: with its own baseline alone it would start.
    const much = await worthOf(0.2, 0.02);
    expect(much.alone).toBeLessThanOrEqual(much.most);
    expect(much.worth).toMatchObject({ go: false, codes: ['too_few'], basis: 'past' });
    // A tenth of it: the higher mean shortens nothing.
    const little = await worthOf(0.05, 0.5);
    expect(little.alone).toBeGreaterThan(little.most);
    expect(little.worth).toMatchObject({ go: false, codes: ['too_few'] });
    expect(little.worth.forecast?.daysFor50).toBe(little.alone);
  });

  it('is not asked for past figures when the ended tests have 50 units', async () => {
    const { where, now } = await fresh(scope);
    const { kind, past } = kindWith(scope, 'good', { goals: () => [OFTEN], maxDays: 365 });
    const totals = [chose('a', 50, 20), chose('b', 50, 20)];
    await plantEnded(where, kind, { ...endedBefore(now, 10), subject: 'another' }, totals);
    const { row } = await ask(where, kind, now);
    expect(row).toMatchObject({ state: 'written', forecast: { basis: 'tests' } });
    expect(past).not.toHaveBeenCalled();
  });

  it('is not asked for them when the ended tests cannot be read', async () => {
    const { where, now } = await fresh(scope);
    const { kind, past } = kindWith(scope, 'good');
    seam.figures = () => Promise.reject(new TypeError('SECRET'));
    const { row } = await ask(where, kind, now);
    expect(row).toMatchObject({ ...NO_FORECAST, forecast: null });
    expect(past).not.toHaveBeenCalled();
  });

  it('is not asked for them for a goal nothing can be worked out for', async () => {
    const goal = goalOf(newKind(scope));
    const goals: Partial<Goal>[] = [
      { baseline: 0 },
      { measure: 'rate' },
      // Nobody who came in the last 180 days has a result yet.
      { afterHours: 180 * 24 },
    ];
    for (const over of goals) {
      const { kind, past } = kindWith(scope, 'good');
      const worth = await worthAt(where(), { ...kind, goals: () => [{ ...goal, ...over }] });
      expect(worth).toMatchObject({ go: false, codes: ['no_forecast'], basis: 'tests' });
      expect(past).not.toHaveBeenCalled();
    }
  });

  it('has the age of its figures from the end of the goal’s window, not from now', async () => {
    const goals = () => [goal('chosen_30d', { afterHours: 720, baseline: 0.1 })];
    const ago = (days: number) => day(NOW, -days).toISOString();
    const worthOf = async (from: number, until: number) => {
      const { kind } = kindWith(
        scope,
        async (_read, _subject, asked, window) => ({
          ...pastOf(asked, window),
          ...{ from: ago(from), until: ago(until) },
        }),
        { goals, maxDays: 365 },
      );
      return worthAt(where(), kind);
    };
    // The newest units with a result came 30 days ago, and 30 more are still fresh.
    expect(await worthOf(80, 60)).toMatchObject({ go: true, basis: 'past' });
    expect(await worthOf(80, 60.01)).toMatchObject({ go: false, basis: 'tests' });
    // Units of yesterday have no result yet.
    expect(await worthOf(21, 1)).toMatchObject({ go: false, basis: 'tests' });
  });

  it('cannot change what is decided with through what it is given', async () => {
    const goal = goalOf(newKind(scope));
    const { kind } = kindWith(
      scope,
      async (_read, _subject, asked, window) => {
        const answer = pastOf(asked, window);
        asked.baseline = 0.9;
        window.until.setTime(0);
        return answer;
      },
      { goals: () => [goal] },
    );
    const { baseline } = goal;
    expect(await worthAt(where(), kind)).toMatchObject({ go: true, basis: 'past' });
    expect(goal.baseline).toBe(baseline);
  });
});

describe('revenue that the platform measures', () => {
  const now = new Date('1993-07-01T00:00:00.000Z');
  const sql = (text: string, params: unknown[] = []) =>
    withConn('migrator', 'platform', (c) => c.query(text, params));
  const empty = async () => {
    await sql(`delete from platform.signups where created_at < '1995-01-01Z'`);
    await sql(`delete from platform.revenue_entries where paid_at < '1995-01-01Z'`);
  };
  let freeRows: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    freeRows = await holdOldRows();
    await empty();
  }, 120_000);
  afterAll(async () => {
    await empty();
    await freeRows?.();
  });

  it('is never asked for: its figures are the signups, with payers and without', async () => {
    const goal = revenueGoal({
      ...{ days: 7, longestTrialDays: 0, currency: 'EUR', baseline: 100 },
      ...{ capMinor: 5_000, uncutCapMinor: 5_000, uncutBaseline: 100 },
    });
    const measure: TestKind['measure'] = (read, asked, units) => {
      if (read.scope !== 'platform') throw new Error('the wrong home');
      return measureRevenue(read.platform, asked, units);
    };
    const { kind, past } = kindWith('platform', 'good', { goals: () => [goal], measure });
    const at = new Date(now.getTime() - 20 * DAY).toISOString();
    // 49 people, so there is little history.
    await sql(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, created_at)
       select gen_random_uuid(), 'b@example.test', gen_random_uuid(), 'First',
              'first-' || gen_random_uuid(), 'testing', 1, $1::timestamptz
         from generate_series(1, 49)`,
      [at],
    );
    const usual = () => baselineOf(kind.key, 's', { now, goal });
    expect(await usual()).toMatchObject({ n: 49, mean: 0, hitShare: 0, littleHistory: true });
    const refused = { go: false, codes: ['no_forecast'], basis: 'tests', n: 49 };
    expect(await worthAt(null, kind, now)).toMatchObject({ ...refused, littleHistory: true });

    await sql(
      `insert into platform.revenue_entries
         (source, source_id, line, tenant_id, user_id, signed_up_at, amount_minor, currency,
          paid_at, period_from, period_to)
       select 'invoice', 'first_' || user_id, 'il', null, user_id, created_at, 5000, 'EUR',
              created_at, created_at, created_at + interval '7 days'
         from platform.signups where created_at = $1::timestamptz limit 7`,
      [at],
    );
    expect(await usual()).toMatchObject({ n: 49, mean: 5_000 / 7, littleHistory: true });
    expect(await worthAt(null, kind, now)).toMatchObject({ ...refused, littleHistory: true });
    expect(past).not.toHaveBeenCalled();

    // The same goal where the platform measures nothing itself: there the ended tests count.
    const own = kindWith('platform', 'good', { goals: () => [goal] });
    await worthAt(null, own.kind, now);
    expect(own.past).toHaveBeenCalledTimes(1);
    // Nor does it measure anything for a tenant's kind, whoever measures there.
    const ofTenant = kindWith('tenant', 'good', {
      ...{ goals: () => [goal], maxDays: 365 },
      measure: async () => new Map(),
    });
    expect(await worthAt(mine, ofTenant.kind)).toMatchObject({ basis: 'past', n: 4_000 });
    expect(ofTenant.past).toHaveBeenCalledTimes(1);
  });
});

// ---------- a test, from its start to its end ----------

interface Ran {
  row: TestRow;
  report: TestReport;
  totals: readonly TotalRow[];
}
const STAFF: Actor = { userId: null, staffId: newId(), requestId: 'first-test' };

/**
 * Starts the test of a proposal, or of none, as the AI will (TAB4S04b, S05c): with the goals the kind
 * gives. Then its ticks and passes for 12 days, with these results from the first day on; answers how
 * it stood, and ends it.
 */
async function run(
  where: Where,
  kind: TestKind,
  now: Date,
  rows: readonly ReturnType<typeof handed>[],
  proposal?: Proposal,
): Promise<Ran> {
  const input: TestInput = {
    ...{ kind: kind.key, subject: 's', name: 'The words', goals: kind.goals('s') },
    versions: [
      { ref: 'now', content: { words: 'Sign up' } },
      { ref: 'new', content: { words: 'Join' } },
    ],
    ...{ shares: EIGHTY, minDays: kind.minDays, maxDays: kind.maxDays },
  };
  const db = authDb('admin');
  const own = where && getTenantDb(where.tenantId, 'admin');
  const by = { origin: 'ai' } as const;
  const { testId } = own
    ? await createTenantTest(own, STAFF, input)
    : await db.transaction((tx) => createPlatformTest(tx, input, by));
  if (!own) tests.push(testId);
  if (own) await startTenantTest(own, STAFF, testId, { rev: 1, now });
  else {
    const confirm = { codes: [], rev: 1 };
    const forecast = await forecastAhead(testId, confirm, now);
    await db.transaction((tx) => startPlatformTest(tx, testId, by, confirm, now, forecast));
  }
  if (proposal) {
    const started = { state: 'started', testId, testRev: 1 } as const;
    expect(await homeAt(where).move(proposal.id, proposal.rev, started, now)).not.toBeNull();
  }

  const totals = { testId, source: 'counted', seq: 1, rows };
  if (own) await putTenantTotals(own, STAFF, totals);
  else await db.transaction((tx) => putPlatformTotals(tx, totals));
  const cursors = `${prefix}-tick-${newId()}`;
  const part = experimentsPart({ steps: [dueUnitsStep, verdictsStep] });
  const tick = async (at: Date) => {
    // As on the platform the figures alone: what the watch does with them is in tenant-watch.test.ts.
    if (where) {
      await tenantTick(jobContext(where.tenantId).ctx, { now: at, steps: [tenantFiguresStep] });
    } else await part.run({ now: at, left: () => 60_000, cursorPrefix: cursors });
    await runProposalTick(passAt(where, at, cursors));
  };
  for (const days of [1, 5, 12]) await tick(day(now, days));
  const at = day(now, 12);
  const row = own ? await readTenantTest(own, testId) : await readPlatformTest(db, testId);
  const ran: Ran = {
    row: row as TestRow,
    report: own ? await tenantReportOf(own, testId, at) : await reportOf(testId, { now: at }),
    totals: own ? await tenantFiguresOf(own, testId) : await figuresOf(testId),
  };
  const why = { outcome: 'undecided', code: 'max_days' } as const;
  if (own) await stopTenantTest(own, STAFF, testId, why, { now: at });
  else await db.transaction((tx) => stopPlatformTest(tx, testId, why, by, at));
  return ran;
}
const handed = (version: 'a' | 'b', n: number, hits: number) => ({
  ...{ goal: 'chosen_1d', stage: 1, version, n },
  ...{ sum: hits, squares: hits, hits },
});

describe.each(HOMES)('a test of the home %s that started on past figures', (scope) => {
  it('has the goals, the verdict and the report it has without them, and asks for none', async () => {
    const { where, now } = await fresh(scope);
    // Nine in ten did it before any test, where the goal expects one in ten.
    const { kind, past } = kindWith(scope, async (_read, _subject, goal, window) =>
      pastOf(goal, window, { mean: 0.9 }),
    );
    const { row: proposal } = await ask(where, kind, now);
    expect(proposal).toMatchObject({ state: 'written', forecast: { basis: 'past' } });
    const plain = newKind(scope, {}, []);
    const asked = past.mock.calls.length;

    // Every second one, in both versions, in the numbers their shares give.
    const rows = [handed('a', 16_000, 8_000), handed('b', 4_000, 2_000)];
    const withFigures = await run(where, kind, now, rows, proposal);
    expect(past).toHaveBeenCalledTimes(asked);
    const without = await run(where, plain, now, rows);

    expect(withFigures.row.goals).toEqual(kind.goals('s'));
    expect(withFigures.row.goals).toEqual(without.row.goals);
    // The start made its own forecast, from ended tests, and there are none.
    expect(withFigures.row.forecast).toEqual(without.row.forecast);
    expect(withFigures.totals).toEqual(without.totals);
    expect(withFigures.report).toEqual(without.report);
    const inputOf = ({ row, totals }: Ran) =>
      verdictInputOf({ test: row, totals, counts: [], own: null, now: day(now, 12) });
    const input = inputOf(withFigures);
    expect(input).toEqual(inputOf(without));
    if (!input) throw new Error('no input');
    expect(input.goal.baseline).toBe(0.1);
    expect(verdictOf(input).state).toBe(withFigures.report.verdict);
    expect(withFigures.report.verdict).not.toBe('no_difference');
    // The same results, had the mean of the past become the baseline of the goal.
    const moved = verdictOf({ ...input, goal: { ...input.goal, baseline: 0.9 } });
    expect(moved.state).toBe('no_difference');
  });

  it('is told with the days it was started on', async () => {
    const { where, now } = await fresh(scope);
    const ago = day(NOW, -20);
    const { kind } = kindWith(scope, 'good');
    const { row: proposal } = await ask(where, kind, now);
    const plain = newKind(scope, {}, []);
    const rows = [handed('a', 400, 40), handed('b', 100, 11)];
    await run(where, kind, ago, rows, proposal);
    await run(where, plain, ago, rows);
    const session = { staffId: newId(), roleKey: 'owner', secondFactor: true as const };
    const app = adminTestApp({ session, reportError: () => {} });
    const lineOf = async ({ key }: TestKind) => {
      const { data } = await app.call('experiments.results', {
        kind: key,
        ...(where ? { tenantId: where.tenantId } : {}),
      });
      const { rows: results } = data as {
        rows: { lines: { code: string; text: string }[] }[];
      };
      expect(results).toHaveLength(1);
      return (results[0]?.lines ?? []).filter(({ code }) => code.startsWith('forecast.'));
    };
    const { daysFor20 } = proposal.forecast as { daysFor20: number };
    expect(await lineOf(kind)).toEqual([
      { code: 'forecast.time', text: expect.stringContaining(`${daysFor20} days`) },
    ]);
    expect((await lineOf(plain)).map(({ code }) => code)).toEqual([
      'forecast.none',
      'forecast.little',
    ]);
  });
});

// ---------- what stays with the kind ----------

/** Every row of the kind in its home, as text. */
async function rowsOf(where: Where, { key }: TestKind): Promise<string> {
  const schema = where ? 'tenant' : 'platform';
  const ofTests = (table: string) =>
    `select to_jsonb(r)::text as t from ${schema}.${table} r
       join ${schema}.experiments e on e.id = r.test_id where e.kind = $1`;
  const statements = [
    `select to_jsonb(r)::text as t from ${schema}.experiment_proposals r where kind = $1`,
    `select to_jsonb(r)::text as t from ${schema}.experiments r where kind = $1`,
    ...['experiment_events', 'experiment_totals'].map(ofTests),
  ];
  const found: { t: string }[] = [];
  for (const text of statements) {
    found.push(
      ...(where
        ? await asTenantOwner<{ t: string }>(where, text, [key])
        : await withConn('migrator', 'platform', (c) => c.query<{ t: string }>(text, [key]))),
    );
  }
  if (where) {
    for (const source of [AUDIT_LOG_SOURCE, OUTBOX_SOURCE]) {
      found.push(
        ...(await asTenantOwner<{ t: string }>(
          where,
          `select to_jsonb(r)::text as t from ${source} r where r.tenant_id = $1::uuid`,
          [where.tenantId],
        )),
      );
    }
  }
  return found.map(({ t }) => t).join('\n');
}

describe.each(HOMES)('what a kind of the home %s says', (scope) => {
  it('is in no request, total, report or row: the days alone are kept', async () => {
    const { where, now } = await fresh(scope);
    const goal = money('chosen_1d', {
      baseline: 250_000,
      capMinor: 1_000_000,
      uncutCapMinor: 2_000_000,
    });
    const planted = { n: 4_919, hits: 2_417, sum: 1_234_567_891, squares: 987_654_321_012_345 };
    const { kind, past } = kindWith(
      scope,
      async (_read, _subject, asked, window) => {
        const { from, until } = pastOf(asked, window);
        return { ...planted, from, until };
      },
      { goals: () => [goal], maxDays: 365 },
    );
    const { row, request } = await ask(where, kind, now);
    expect(row).toMatchObject({ state: 'written', forecast: { basis: 'past' } });
    expect(Object.keys(row.forecast as object).sort()).toEqual([
      'at',
      'basis',
      'codes',
      'daysFor20',
      'daysFor50',
    ]);
    const rows = (['a', 'b'] as const).flatMap((version) =>
      ['chosen_1d', 'chosen_1d:uncut'].map((key) => ({ ...handed(version, 300, 3), goal: key })),
    );
    const ran = await run(where, kind, now, rows, row);
    expect(past).toHaveBeenCalledTimes(2);

    const everything = [
      request,
      await rowsOf(where, kind),
      JSON.stringify(ran),
      ...logged(),
      ...reports,
    ].join('\n');
    expect(everything).toContain(row.id);
    // As numbers of their own: an id may hold the same four digits.
    const { mean, spread } = figuresOfTotals(planted, 1);
    for (const figure of [...Object.values(planted), Math.floor(mean), Math.floor(spread)]) {
      expect(everything).not.toMatch(new RegExp(`(?<![\\w-])${figure}(?![\\w-])`));
    }
  });

  it('in its error is in no log, report or row', async () => {
    const { where, now } = await fresh(scope);
    const mark = `MARK${RUN.slice(-6)}`;
    const { kind } = kindWith(scope, async () => {
      const error = new Error(`it says ${mark}`);
      throw Object.assign(error, { name: mark, code: mark, detail: mark, stack: `    at ${mark}` });
    });
    const { row, request } = await ask(where, kind, now);
    expect(row).toMatchObject(NO_FORECAST);
    await settleReports();
    expect(reports).toHaveLength(1);
    const stored = await rowsOf(where, kind);
    expect(stored).toContain(row.id);
    expect([request, stored, ...logged(), ...reports].join('\n')).not.toContain(mark);
  });
});

describe('two tenants with the same kind and subject', () => {
  it('each get the reader and the answer of their own', async () => {
    const pair = [await newTenant(TESTS), await newTenant(TESTS)] as const;
    const units = new Map(pair.map(({ tenantId }, i) => [tenantId, i === 0 ? 4_000 : 2_500]));
    const here = barrier(2);
    const { kind, past } = kindWith('tenant', async (read, _subject, goal, window) => {
      if (read.scope !== 'tenant') throw new Error('not of a tenant');
      await here();
      // By its database, which must be that of the reader.
      const [row] = await read.db.read((tx) =>
        tx.query<{ id: string }>(`select current_setting('app.tenant_id') as id`),
      );
      if (row?.id !== read.tenantId) throw new Error('another tenant');
      return pastOf(goal, window, { n: units.get(read.tenantId) });
    });
    answering();
    const now = new Date(Date.UTC(2014, cases, 3, 12));
    cases += 1;
    await Promise.all(
      pair.map((tenant, i) => runProposalTick(passAt(tenant, now, `${prefix}-pair-${i}`))),
    );
    const days = [];
    for (const tenant of pair) {
      const n = units.get(tenant.tenantId) as number;
      const [row] = await homeAt(tenant).of(kind.key, 's');
      const hits = n / 10;
      const figures = figuresOfTotals({ n, sum: hits, squares: hits, hits }, n / 20);
      const own = daysBy(goalOf(kind), figures);
      expect(row).toMatchObject({ state: 'written', forecast: { ...own, basis: 'past' } });
      days.push(own.daysFor50);
    }
    expect(days[0]).not.toBe(days[1]);
    expect(past.mock.calls.map(([read]) => (read as { tenantId: string }).tenantId).sort()).toEqual(
      pair.flatMap(({ tenantId }) => [tenantId, tenantId]).sort(),
    );
    expect(reports).toEqual([]);
  });

  it('wait for no other, and neither does the watch, when one gives no answer', async () => {
    const [slow, quick] = [await newTenant(TESTS), await newTenant(TESTS)];
    let hangs!: () => void;
    const hanging = new Promise<void>((resolve) => {
      hangs = resolve;
    });
    const { kind } = kindWith('tenant', (read, _subject, goal, window) => {
      if (read.scope === 'tenant' && read.tenantId === quick.tenantId) {
        return Promise.resolve(pastOf(goal, window));
      }
      hangs();
      return new Promise(() => {});
    });
    answering();
    const now = new Date(Date.UTC(2014, cases, 3, 12));
    cases += 1;
    const ended: string[] = [];
    const pass = async (tenant: TestTenant, name: string) => {
      await runProposalTick(passAt(tenant, now, `${prefix}-${name}`));
      ended.push(name);
    };
    const waiting = pass(slow, 'slow');
    await hanging;
    await pass(quick, 'quick');
    const part = experimentsPart({ steps: [dueUnitsStep, verdictsStep] });
    const cursorPrefix = `${prefix}-watch`;
    expect(await part.run({ now, left: () => 60_000, cursorPrefix })).toMatchObject({ ran: true });
    ended.push('watch');
    await waiting;
    expect(ended).toEqual(['quick', 'watch', 'slow']);
    expect(await homeAt(quick).of(kind.key, 's')).toMatchObject([
      { state: 'written', forecast: { basis: 'past' } },
    ]);
    expect(await homeAt(slow).of(kind.key, 's')).toMatchObject([NO_FORECAST]);
  }, 30_000);
});
