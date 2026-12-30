// Whether a test is worth starting (TAB4S03c), over both homes on the real database: what the
// forecast is made from, the exact border, and that figures that cannot be read never count as "go
// ahead". The cases that ask go through the runner, in 2013; the signups lie in 1994.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { forecast } from '@erp/experiment-rules';
import { modelHooks } from '@erp/server/adapters';
import {
  type BaselineFigures,
  measureRevenue,
  revenueGoal,
  type TestKind,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runProposalTick } from '../../../src/experiments/index.ts';
import { NEW_VERSION_SHARE, worthStarting } from '../../../src/experiments/propose/worth.ts';
import { holdOldRows } from '../../revenue/old-rows.ts';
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
} from './ended-tests.ts';
import { answering, DAY, newTenant, removeTenants, TESTS } from './tenant-support.ts';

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

const NOW = new Date();
const HOMES = ['platform', 'tenant'] as const;
let mine: TestTenant;
beforeAll(async () => {
  mine = await newTenant(TESTS);
}, 60_000);
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  seam.figures = null;
  modelHooks.languageModel = null;
  await removeKinds();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await removeEndedTests();
  await removeTenants();
});

const errors = () => vi.mocked(console.error).mock.calls.map((call) => String(call[0]));
/** 4,000 units in 20 days, one in ten of `a` chose: a test of the kind takes days, not months. */
const HISTORY = [chose('a', 2_000, 200), chose('b', 2_000, 200)];
/** Those 200 a day in a test that gives 2,000 of 10,000 to `b`, by the rules' own arithmetic. */
const DAYS = forecast({
  goal: { measure: 'share', better: 'more', baseline: 0.1, tolerance: 0.1, uncutBaseline: null },
  spread: Math.sqrt(0.1 - 0.01),
  share: 0.2,
  unitsPerDay: 200,
  afterHours: 24,
  challengers: 1,
});
const NO_HISTORY = {
  go: false,
  codes: ['no_forecast'],
  forecast: { daysFor20: null, daysFor50: null, codes: ['little_history'] },
};

describe.each(HOMES)('a test of the home %s', (scope) => {
  const where = (): Where => (scope === 'tenant' ? mine : null);
  const worth = (kind: TestKind, share = NEW_VERSION_SHARE) =>
    worthStarting(homeAt(where()), kind, 's', share, NOW);

  it('without an ended test of its kind has no forecast; with one, on another subject too, it has', async () => {
    const kind = newKind(scope);
    expect(await worth(kind)).toMatchObject(NO_HISTORY);
    // Tests of another kind, and those that ended longer than 180 days ago, are no history.
    await plantEnded(where(), newKind(scope), endedBefore(NOW, 10), HISTORY);
    await plantEnded(where(), kind, endedBefore(NOW, 181), HISTORY);
    expect(await worth(kind)).toMatchObject(NO_HISTORY);

    await plantEnded(where(), kind, { ...endedBefore(NOW, 10), subject: 'another' }, HISTORY);
    expect(await worth(kind)).toEqual({
      go: true,
      forecast: { ...DAYS, codes: [], at: NOW.toISOString() },
      ...{ basis: 'tests', n: 2_000, littleHistory: false },
    });
    expect(errors()).toEqual([]);
  });

  it('goes when it needs exactly the longest time of its kind, and not with one day more', async () => {
    const kind = newKind(scope);
    await plantEnded(where(), kind, endedBefore(NOW, 10), HISTORY);
    const days = DAYS.daysFor50 as number;
    expect(days).toBeGreaterThan(1);
    expect(await worth({ ...kind, maxDays: days })).toMatchObject({ go: true });
    expect(await worth({ ...kind, maxDays: days - 1 })).toMatchObject({
      go: false,
      codes: ['too_few'],
      forecast: DAYS,
    });
    // A smaller share of the new version needs longer.
    expect(await worth({ ...kind, maxDays: days }, 1_000)).toMatchObject({ codes: ['too_few'] });
  });

  it('whose goals throw does not go', async () => {
    const goals = () => {
      throw new TypeError('SECRET');
    };
    const kind = newKind(scope);
    expect(await worth({ ...kind, goals })).toEqual({
      go: false,
      codes: ['no_forecast'],
      forecast: null,
    });
    expect(errors()).toEqual([
      `experiments tick: worth failed for the kind ${kind.key} (TypeError)`,
    ]);
  });
});

describe('a goal of revenue that the platform measures', () => {
  const now = new Date('1994-07-01T00:00:00.000Z');
  const sql = (text: string, params: unknown[] = []) =>
    withConn('migrator', 'platform', (c) => c.query(text, params));
  const empty = async () => {
    await sql(`delete from platform.signups where created_at < '1995-01-01Z'`);
    await sql(`delete from platform.revenue_entries where paid_at < '1995-01-01Z'`);
  };
  /** `n` people who signed up `days` before `now`. */
  const signUp = (n: number, days: number) =>
    sql(
      `insert into platform.signups
         (id, email, user_id, company_name, subdomain, plan_key, seats, created_at)
       select gen_random_uuid(), 'b@example.test', gen_random_uuid(), 'Worth',
              'worth-' || gen_random_uuid(), 'testing', 1, $2::timestamptz
         from generate_series(1, $1::int)`,
      [n, new Date(now.getTime() - days * DAY).toISOString()],
    );
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    release = await holdOldRows();
    await empty();
  }, 120_000);
  afterAll(async () => {
    await empty();
    await release?.();
  });

  it('has a forecast from one paying company, without any ended test, and none without', async () => {
    const goal = revenueGoal({
      days: 7,
      longestTrialDays: 0,
      currency: 'EUR',
      baseline: 100,
      capMinor: 5_000,
      uncutCapMinor: 5_000,
      uncutBaseline: 100,
    });
    const kind = newKind('platform', {
      goals: () => [goal],
      measure: (read, asked, units) => {
        if (read.scope !== 'platform') throw new Error('the wrong home');
        return measureRevenue(read.platform, asked, units);
      },
    });
    const worth = () => worthStarting(homeAt(null), kind, 's', NEW_VERSION_SHARE, now);
    // 60 whose 7 days are over, and enough of a day that the test can end within ten years.
    await signUp(60, 8);
    await signUp(500, 2);
    expect(await worth()).toMatchObject({
      go: false,
      codes: ['no_forecast'],
      forecast: { daysFor20: null, daysFor50: null, codes: [] },
    });

    // One who signed up 8 days ago paid 50.00 for the 7 days of the goal.
    const at = new Date(now.getTime() - 8 * DAY).toISOString();
    await sql(
      `insert into platform.revenue_entries
         (source, source_id, line, tenant_id, user_id, signed_up_at, amount_minor, currency,
          paid_at, period_from, period_to)
       select 'invoice', 'worth_' || user_id, 'il', null, user_id, created_at, 5000, 'EUR',
              created_at, created_at, created_at + interval '7 days'
         from platform.signups where created_at = $1::timestamptz limit 1`,
      [at],
    );
    // One payer in 60 takes longer than a kind may wait, yet there is a forecast.
    expect(await worth()).toMatchObject({
      codes: ['too_few'],
      forecast: { daysFor50: expect.any(Number), codes: [] },
    });
    expect(errors()).toEqual([]);
  });
});

describe('an answer', () => {
  const prefix = `tab4-worth-${newId()}`;
  let release: (() => Promise<void>) | undefined;
  beforeAll(async () => {
    release = await holdAiSettings();
  }, 600_000);
  afterAll(async () => {
    await removeCursors(prefix);
    await release?.();
  });

  let cases = 0;
  /** One pass that asks about `s`; answers the request, the row and how many tests there are. */
  async function ask(
    scope: (typeof HOMES)[number],
    { hasHistory = false, figures = null }: { hasHistory?: boolean; figures?: typeof seam.figures },
  ) {
    const now = new Date(Date.UTC(2013, cases, 3, 12));
    cases += 1;
    // A tenant of its own: it is asked once a week.
    const where = scope === 'tenant' ? await newTenant(TESTS) : null;
    const kind = newKind(scope);
    if (hasHistory) {
      await plantEnded(where, kind, { ...endedBefore(now, 10), subject: 'another' }, HISTORY);
    }
    seam.figures = figures;
    const model = answering();
    const pass = await runProposalTick(passAt(where, now, `${prefix}-${cases}`));
    expect(pass).toMatchObject({ failed: 0, entered: 1, asked: { scope, state: 'written' } });
    expect(model.doGenerateCalls).toHaveLength(1);
    const home = homeAt(where);
    const [row, ...more] = await home.of(kind.key, 's');
    expect(more).toEqual([]);
    const tests = await home.testsOf(kind.key, 's');
    expect(tests.open).toBe(false);
    return { kind, row, request: JSON.stringify(model.doGenerateCalls[0]?.prompt) };
  }

  it.each(HOMES)(
    'that can teach something stays `written`, and the model was told the days: %s',
    async (scope) => {
      const { row, request } = await ask(scope, { hasHistory: true });
      expect(row).toMatchObject({
        state: 'written',
        codes: [],
        forecast: { ...DAYS, codes: [], basis: 'tests' },
      });
      expect(request).toContain(`20 percent shows: about ${DAYS.daysFor20} days`);
      expect(request).toContain(`50 percent shows: about ${DAYS.daysFor50} days`);
      expect(errors()).toEqual([]);
    },
  );

  const secret = 'SECRET figures';
  it.each(
    HOMES.flatMap((scope) => [
      {
        scope,
        what: 'that throw',
        figures: () => Promise.reject(new TypeError(secret)),
        code: 'TypeError',
      },
      {
        scope,
        what: 'that never answer',
        figures: () => new Promise<BaselineFigures>(() => {}),
        code: 'no_answer',
      },
    ]),
  )(
    'TAB4 attack 10: with figures $what it is `too_few`: $scope',
    async ({ scope, figures, code }) => {
      const { kind, row, request } = await ask(scope, { hasHistory: true, figures });
      expect(row).toMatchObject({ state: 'too_few', codes: ['no_forecast'], forecast: null });
      // Its version is kept for staff.
      expect(row?.versions).toHaveLength(2);
      expect(request).toContain('Not known.');
      // Once for the question and once for the answer.
      const said = `experiments tick: worth failed for the kind ${kind.key} (${code})`;
      expect(errors()).toEqual([said, said]);
    },
    30_000,
  );

  it.each(HOMES)(
    'TAB4 attack 10: without a history (`daysFor50: null`) it is `too_few`: %s',
    async (scope) => {
      const { row, request } = await ask(scope, {});
      expect(row).toMatchObject({
        state: 'too_few',
        codes: ['no_forecast'],
        forecast: { daysFor20: null, daysFor50: null, codes: ['little_history'] },
      });
      expect(row?.versions).toHaveLength(2);
      expect(request).toContain('Not known.');
    },
  );

  it.each(HOMES)('that would take too long is `too_few` with its forecast: %s', async (scope) => {
    const slow = { n: 100, mean: 0.1, spread: 0.3, hitShare: 0.1, unitsPerDay: 5 };
    const caps = { capMinor: null, uncutCapMinor: null, uncutBaseline: null };
    const { row, request } = await ask(scope, {
      figures: async () => ({ ...slow, ...caps, littleHistory: false }),
    });
    const { daysFor50 } = (row?.forecast ?? {}) as { daysFor50?: number };
    expect(row).toMatchObject({ state: 'too_few', codes: ['too_few'] });
    expect(daysFor50).toBeGreaterThan(30);
    expect(request).toContain(`50 percent shows: about ${daysFor50} days`);
  });
});
