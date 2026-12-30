// What is normal for a goal of a platform test (TAB2S06b): the sample made again from signups and
// what they paid, the totals of ended tests, and the forecast a start stores.
//
// erp_test is shared, and `baselineOf` reads the signups of everybody. So the stories lie in years no
// other test stores (1980 to 1989), and this file empties them before each story. While it runs, no
// other file clears rows that old (`holdOldRows`).
import { randomUUID } from 'node:crypto';
import { authDb, type Row, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, pollUntil, withConn } from '@erp/db/testing';
import { forecast } from '@erp/experiment-rules';
import { checkTest, type Goal, type TestInput } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  BASELINE_DAYS,
  type By,
  columnsOf,
  defineTestKind,
  measureRevenue,
  paidGoal,
  revenueGoal,
  signedUpGoal,
  startForecast,
  type TestKind,
  type TestRow,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { platformRow } from '../../../server/test/experiments/platform-tests.ts';
import { standIns } from '../../../server/test/experiments/stand-in-kinds.ts';
import {
  baselineOf,
  createPlatformTest,
  forecastAhead,
  readPlatformTest,
  startPlatformTest,
} from '../../src/experiments/index.ts';
import { keepDeletedSignups, SIGNUP_DAYS } from '../../src/revenue/deleted-signups.ts';
import { holdOldRows } from '../revenue/old-rows.ts';
import { deleteTests } from './platform-home.ts';
import { goal, testInput, version } from './stories/input.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

const seam = vi.hoisted(() => ({ failing: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    authDb: (...args: Parameters<typeof real.authDb>) => {
      const db = real.authDb(...args);
      const query: SqlRunner['query'] = (text, params) =>
        seam.failing && text.includes('experiment_totals')
          ? db.query('select 1 / 0')
          : db.query(text, params);
      return { ...db, query };
    },
  };
});

const db = authDb('admin');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const RUN = randomUUID().slice(0, 8);
const STAFF: By = { origin: 'staff', staffId: newId() };

const KIND: TestKind = {
  ...standIns().platform,
  key: `standin.baseline.r${RUN}`,
  measure: (read, asked, units) => {
    if (read.scope !== 'platform') throw new Error('the wrong home');
    return measureRevenue(read.platform, asked, units);
  },
};

/** Days 1 to 30 after the signup, in euros. */
const REVENUE: Goal = revenueGoal({
  days: 30,
  longestTrialDays: 0,
  currency: 'EUR',
  baseline: 1000,
  capMinor: 10_000,
  uncutCapMinor: 40_000,
  uncutBaseline: 1100,
});

const sql = <R extends Row>(text: string, params: unknown[] = []): Promise<R[]> =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

async function emptyYears(): Promise<void> {
  await sql(`delete from platform.signups where created_at < '1990-01-01'`);
  await sql(`delete from platform.revenue_entries where paid_at < '1990-01-01'`);
  await sql(`delete from platform.deleted_signups where signed_up_at < '1990-01-01'`);
}

const made: string[] = [];
const reports: string[] = [];
let release: (() => Promise<void>) | undefined;
beforeAll(async () => {
  defineTestKind(KIND);
  release = await holdOldRows();
}, 120_000);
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
  seam.failing = false;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
afterAll(async () => {
  try {
    removeTestKindForTests(KIND.key);
    await emptyYears();
  } finally {
    await release?.();
  }
  await sql('delete from platform.experiment_totals where test_id = any($1::uuid[])', [made]);
  await deleteTests(made);
});

const plus = (time: string, days: number) => new Date(Date.parse(time) + days * DAY).toISOString();

/** A signup; `userId` null: somebody who never signed in. */
async function signUp(at: string, userId: string | null = randomUUID()): Promise<string> {
  await sql(
    `insert into platform.signups
       (id, email, user_id, company_name, subdomain, plan_key, seats, created_at)
     values ($1::uuid, 'b@example.test', $2::uuid, 'Baseline', $3, 'testing', 1, $4::timestamptz)`,
    [randomUUID(), userId, `base-${randomUUID()}`, at],
  );
  return userId ?? '';
}

let lines = 0;
/** What a company of `userId`, signed up at `at` and deleted since, paid that day for `days` days. */
async function paid(
  userId: string,
  at: string,
  amount: number,
  { days = 30, source = 'invoice', currency = 'EUR' } = {},
): Promise<void> {
  lines += 1;
  await sql(
    `insert into platform.revenue_entries
       (source, source_id, line, tenant_id, user_id, signed_up_at, amount_minor, currency,
        paid_at, period_from, period_to)
     values ($1, $2, 'il', null, $3::uuid, $4::timestamptz, $5, $6, $4::timestamptz,
             $4::timestamptz, $7::timestamptz)`,
    [source, `base_${RUN}_${lines}`, userId, at, amount, currency, plus(at, days)],
  );
}

/**
 * Deletes these signups as the deletion of one company does at `now`; `steps` runs in its
 * transaction, `gone` once they are deleted and `kept` once their times are kept.
 */
const deleted = (
  now: Date,
  signups: readonly (readonly [userId: string, at: string])[],
  steps: { gone?: () => Promise<void>; kept?: (tx: SqlRunner) => Promise<void> } = {},
) =>
  db.transaction(async (tx) => {
    const gone: { userId: string; at: string }[] = [];
    for (const [userId, at] of signups) {
      gone.push(
        ...(await tx.query<{ userId: string; at: string }>(
          `delete from platform.signups where user_id = $1::uuid and created_at = $2::timestamptz
           returning user_id::text as "userId", created_at::text as at`,
          [userId, at],
        )),
      );
    }
    expect(gone).toHaveLength(signups.length);
    await steps.gone?.();
    await keepDeletedSignups(tx, gone, now);
    await steps.kept?.(tx);
  });
/** The kept times of this file's years, with the people each counts. */
const keptTimes = async () =>
  (
    await sql<{ at: Date; people: number }>(
      `select signed_up_at as at, people from platform.deleted_signups
        where signed_up_at < '1990-01-01' order by 1`,
    )
  ).map(({ at, people }) => [at.toISOString(), people]);

describe('the baseline of revenue', () => {
  beforeEach(emptyYears);

  it('the sample is made again from signups and what they paid, before any cut', async () => {
    const NOW = new Date('1985-07-01T00:00:00.000Z');
    const at = (i: number) => plus('1985-02-01T10:00:00.000Z', i);
    // 20 people, one a day from 1 February on. Ten pay nothing. The others, in minor units:
    //   1000 (2000 for 60 days, of which the goal counts 30), 1200 (2000, of which 800 came back),
    //   1500 (the company is deleted and its signup gone), 1500 (600 and 900 for two companies),
    //   2000, 2400, 3000, 4500, 9000, 60000.
    for (let i = 0; i < 10; i += 1) await signUp(at(i));
    await paid(await signUp(at(10)), at(10), 2000, { days: 60 });
    const refunded = await signUp(at(11));
    await paid(refunded, at(11), 2000);
    await paid(refunded, at(11), -800, { source: 'refund' });
    await paid(randomUUID(), at(12), 1500);
    const twice = await signUp(at(13));
    await signUp(at(15), twice);
    await paid(twice, at(13), 600);
    // Paid for days 3 to 32 of the person, of which 28 count: 964 × 28 / 30 is 899.7, so 900.
    await paid(twice, at(15), 964);
    for (const [i, amount] of [2000, 2400, 3000, 4500, 9000, 60_000].entries()) {
      await paid(await signUp(at(14 + i)), at(14 + i), amount);
    }
    // Not in the sample: one whose goal time is not over, one who paid in a currency without a rate,
    // one of more than 180 days ago, one without a user, and one of a later day than now.
    await paid(await signUp('1985-06-20T10:00:00.000Z'), '1985-06-20T10:00:00.000Z', 70_000);
    await paid(await signUp(at(20)), at(20), 70_000, { currency: 'USD' });
    await paid(await signUp('1984-12-01T10:00:00.000Z'), '1984-12-01T10:00:00.000Z', 70_000);
    await signUp(at(1), null);
    await signUp('1985-07-02T10:00:00.000Z');

    const got = await baselineOf(KIND.key, 'pro', { now: NOW, goal: REVENUE });
    // Ten values are not zero. The cap is the 9th of them, 9000, the further cap the 10th, 60000.
    // Cut at 9000: 1000 + 1200 + 1500 + 1500 + 2000 + 2400 + 3000 + 4500 + 9000 + 9000 = 35,100, by 20
    // is 1755; the squares are 207,950,000, by 20 is 10,397,500, less 1755² is 7,317,475, root 2705.08.
    // Cut at 60000: 86,100 by 20 is 4305. A day: 20 people, the one of June and the one in dollars, in
    // 180 days, as the first signup is older.
    expect(got).toEqual({
      n: 20,
      mean: 1755,
      spread: expect.closeTo(Math.sqrt(7_317_475), 6),
      hitShare: 0.5,
      capMinor: 9000,
      uncutCapMinor: 60_000,
      uncutBaseline: 4305,
      unitsPerDay: 22 / 180,
      littleHistory: true,
    });

    // The goal made from them is a valid one.
    const made = revenueGoal({
      days: 30,
      longestTrialDays: 14,
      currency: 'EUR',
      baseline: got.mean,
      capMinor: got.capMinor as number,
      uncutCapMinor: got.uncutCapMinor as number,
      uncutBaseline: got.uncutBaseline as number,
    });
    expect(checkTest(testInput(KIND.key, { goals: [made] }))).toEqual([]);
    // Someone paid, so the fallback changes nothing.
    const fallback = { seatMinor: 1000, payShare: 0.1, days: 30 };
    expect(await baselineOf(KIND.key, 'pro', { now: NOW, goal: REVENUE, fallback })).toEqual(got);
  });

  it('without a paying company answers what it has, or the figures of the fallback', async () => {
    const first = '1981-01-01T00:00:00.000Z';
    for (const days of [0, 1, 2, 40, 50]) await signUp(plus(first, days));
    const ask = (days: number, fallback?: { seatMinor: number; payShare: number; days: number }) =>
      baselineOf(KIND.key, 'pro', {
        now: new Date(plus(first, days)),
        goal: REVENUE,
        ...(fallback ? { fallback } : {}),
      });
    // On day 40 there are four signups in 40 days, and the 30 days of three are over.
    expect(await ask(40)).toEqual({
      n: 3,
      mean: 0,
      spread: 0,
      hitShare: 0,
      capMinor: 1,
      uncutCapMinor: 1,
      uncutBaseline: 0,
      unitsPerDay: 4 / 40,
      littleHistory: true,
    });
    // A seat of 1000 a month for 60 days is 2000; one of ten pays.
    expect(await ask(40, { seatMinor: 1000, payShare: 0.1, days: 60 })).toMatchObject({
      n: 3,
      mean: 200,
      uncutBaseline: 200,
      hitShare: 0.1,
      capMinor: 40_000,
      uncutCapMinor: 200_000,
      unitsPerDay: 4 / 40,
    });
    // Before the first day is over it counts as one day; before the first signup there is nothing.
    expect(await ask(0.5)).toMatchObject({ n: 0, unitsPerDay: 1 });
    expect(await ask(-1)).toMatchObject({ n: 0, mean: 0, unitsPerDay: 0 });
    expect(await ask(-1, { seatMinor: 1000, payShare: 0.1, days: 60 })).toMatchObject({
      n: 0,
      mean: 200,
      unitsPerDay: 0,
    });
  });

  describe('when companies are deleted', () => {
    const NOW = new Date('1986-07-01T00:00:00.000Z');
    const at = (day: number) => plus('1986-02-01T10:00:00.000Z', day);
    const ask = (goalAsked: Goal = REVENUE, now = NOW) =>
      baselineOf(KIND.key, 'pro', { now, goal: goalAsked });

    it('the times are kept for the days a baseline reads', () => {
      expect(SIGNUP_DAYS).toBe(BASELINE_DAYS);
    });

    it('each person still counts once, whoever else remembers them', async () => {
      const one = await signUp(at(0));
      // The first of two companies goes, then the second.
      const both = await signUp(at(1));
      await signUp(at(20), both);
      // The first of two goes, the second stays.
      const later = await signUp(at(2));
      await signUp(at(21), later);
      // The second of two goes, the first stays.
      const earlier = await signUp(at(3));
      await signUp(at(22), earlier);
      // The other signup is older than the days that count.
      const old = await signUp('1985-06-01T10:00:00.000Z');
      await signUp(at(4), old);
      // One company with two signups of one person, and one of somebody else at the same moment.
      const twice = await signUp(at(5));
      await signUp(at(23), twice);
      const beside = await signUp(at(5));
      const payer = await signUp(at(6));
      await paid(payer, at(6), 3000);
      const before = await ask();
      expect(before).toMatchObject({ n: 8, mean: 375, hitShare: 1 / 8, unitsPerDay: 8 / 180 });

      await deleted(NOW, [[one, at(0)]]);
      await deleted(NOW, [[both, at(1)]]);
      await deleted(NOW, [[both, at(20)]]);
      await deleted(NOW, [[later, at(2)]]);
      await deleted(NOW, [[earlier, at(22)]]);
      await deleted(NOW, [[old, at(4)]]);
      await deleted(NOW, [
        [twice, at(5)],
        [twice, at(23)],
        [beside, at(5)],
      ]);
      await deleted(NOW, [[payer, at(6)]]);
      expect(await ask()).toEqual(before);
      expect(await keptTimes()).toEqual([
        [at(0), 1],
        [at(1), 0],
        [at(2), 0],
        [at(4), 1],
        [at(5), 2],
        [at(6), 0],
        [at(20), 1],
        [at(22), 0],
        [at(23), 0],
      ]);
      // Nothing but a time and a number: no column could name a person or a company.
      const columns = await sql<{ name: string }>(
        `select attname::text as name from pg_attribute
          where attrelid = 'platform.deleted_signups'::regclass and attnum > 0 order by attnum`,
      );
      expect(columns.map(({ name }) => name)).toEqual(['signed_up_at', 'people']);
    });

    it('two companies of one person deleted at the same time keep that person once', async () => {
      const both = await signUp(at(1));
      await signUp(at(20), both);
      const before = await ask();
      let firstKept = () => {};
      const keptByFirst = new Promise<void>((resolve) => {
        firstKept = resolve;
      });
      let secondKept = false;
      // The second deletes its signup and looks for others when the first has looked and not yet
      // committed; the first commits when the second waits for it, or did not wait.
      let second = Promise.resolve();
      await deleted(NOW, [[both, at(1)]], {
        gone: async () => {
          await new Promise<void>((ready) => {
            second = deleted(NOW, [[both, at(20)]], {
              gone: () => {
                ready();
                return keptByFirst;
              },
              kept: async () => {
                secondKept = true;
              },
            });
            second.catch(() => {});
          });
        },
        kept: async (tx) => {
          const [me] = await tx.query('select pg_backend_pid() as pid');
          firstKept();
          await pollUntil(async () => {
            const [row] = await sql<{ waits: boolean }>(
              `select exists (select 1 from pg_stat_activity x
                               where $1::int = any(pg_blocking_pids(x.pid))) as waits`,
              [me?.pid],
            );
            return secondKept || row?.waits === true;
          });
        },
      });
      await second;
      expect((await keptTimes()).map(([, people]) => people).sort()).toEqual([0, 1]);
      expect(await ask()).toEqual(before);
    });

    it('the signups per day still count from the first signup of all', async () => {
      const founder = await signUp(at(0));
      await signUp(at(100), founder);
      await signUp(at(101));
      // 2 people in the 149 days and 14 hours since 1 February.
      const before = await ask();
      expect(before.unitsPerDay).toBeCloseTo(2 / (149 + 14 / 24), 9);
      await deleted(NOW, [[founder, at(0)]]);
      expect((await ask()).unitsPerDay).toBe(before.unitsPerDay);
    });

    it('takes them into the days of the goal and into the newest 5,000, in the order of their time', async () => {
      await paid(await signUp(at(100)), at(100), 5000);
      await paid(await signUp(at(1)), at(1), 9000);
      const keep = (when: string, people: number) =>
        sql(
          'insert into platform.deleted_signups (signed_up_at, people) values ($1::timestamptz, $2)',
          [when, people],
        );
      // Not older than the goal's 30 days, older than 180, and later than now.
      await keep('1986-06-20T10:00:00.000Z', 7);
      await keep('1985-12-01T10:00:00.000Z', 70);
      await keep('1986-07-02T10:00:00.000Z', 700);
      await keep(at(50), 4998);
      const whole = await ask();
      expect(whole).toMatchObject({ n: 5000, hitShare: 2 / 5000, unitsPerDay: 5007 / 180 });
      expect(whole.uncutBaseline).toBeCloseTo(14_000 / 5000, 9);
      // One more: the oldest of all, who paid 9000, is no longer among the newest 5,000.
      await keep(at(60), 1);
      const cut = await ask();
      expect(cut).toMatchObject({ n: 5000, mean: 1, hitShare: 1 / 5000, unitsPerDay: 5008 / 180 });
    });

    it('nobody paid: they count for the fallback too, and not for the goals read from ended tests', async () => {
      const people = [await signUp(at(0)), await signUp(at(1))];
      const fallback = { seatMinor: 1000, payShare: 0.1, days: 60 };
      const asked = async () => [
        await baselineOf(KIND.key, 'pro', { now: NOW, goal: REVENUE, fallback }),
        await ask(signedUpGoal(0.1)),
        await ask(paidGoal(24 * 30, 0.1)),
      ];
      const before = await asked();
      expect(before).toMatchObject([{ n: 2, mean: 200 }, { n: 0 }, { n: 0 }]);
      for (const [i, id] of people.entries()) await deleted(NOW, [[id, at(i)]]);
      expect(await asked()).toEqual(before);
    });
  });

  it('reads the newest 5,000 signups with their entries in under 3 seconds', async () => {
    // One every half hour from 1 January 1988: 5,100 in 106 days. The oldest 100 paid 1,000,000, every
    // fifth of the others 4900 twice, for two months, of which the goal counts the first.
    await sql(
      `with people as (
         insert into platform.signups
           (id, email, user_id, company_name, subdomain, plan_key, seats, created_at)
         select gen_random_uuid(), 'b@example.test', gen_random_uuid(), 'Baseline',
                'base-' || gen_random_uuid(), 'testing', 1,
                '1988-01-01T00:00:00Z'::timestamptz + i * interval '30 minutes'
           from generate_series(0, 5099) i
         returning user_id, created_at as at,
                   (extract(epoch from created_at - '1988-01-01T00:00:00Z'::timestamptz) / 1800)::int as i)
       insert into platform.revenue_entries
         (source, source_id, line, user_id, signed_up_at, amount_minor, currency, paid_at,
          period_from, period_to)
       select 'invoice', 'base_' || $1 || '_' || i, 'il_' || month, user_id, at,
              case when i < 100 then 1000000 else 4900 end, 'EUR', at + month * interval '30 days',
              at + month * interval '30 days', at + (month + 1) * interval '30 days'
         from people cross join generate_series(0, 1) month
        where i < 100 or i % 5 = 0`,
      [`many_${RUN}`],
    );
    const began = performance.now();
    const got = await baselineOf(KIND.key, 'pro', {
      now: new Date('1988-06-01T00:00:00.000Z'),
      goal: REVENUE,
    });
    const ms = Math.round(performance.now() - began);
    process.stdout.write(`baseline of 5,000 signups: ${ms} ms\n`);
    expect(got).toMatchObject({ n: 5000, mean: 980, hitShare: 0.2, capMinor: 4900 });
    expect(got.unitsPerDay).toBeCloseTo(5100 / 152, 6);
    expect(ms).toBeLessThan(3000);
  });
});

/** An amount the engine does not measure by `measureRevenue`. */
const ORDER = goal('order_value', {
  measure: 'amount',
  afterHours: 48,
  baseline: 500,
  capMinor: 2000,
  uncutCapMinor: 2000,
  uncutBaseline: 500,
  currency: 'EUR',
});
/**
 * The one moment the planted tests are counted back from. A clock read for each of their times puts a
 * millisecond between them, the days no longer divide evenly and the forecast needs a day more.
 */
const MOMENT = new Date();
const ago = (days: number) => new Date(MOMENT.getTime() - days * DAY).toISOString();
const ended = (from: number, intakeUntil: number, to: number): Partial<TestRow> => ({
  state: 'ended',
  outcome: 'stopped',
  startedAt: ago(from),
  intakeUntil: ago(intakeUntil),
  endedAt: ago(to),
});

/** Stores a test of this file's kind with totals `[goal, version, source, n, sum, squares, hits]`. */
async function plant(
  over: Partial<TestRow>,
  totals: readonly [string, string, string, number, number, number, number][],
): Promise<void> {
  const row = platformRow({ kind: KIND.key, goals: [ORDER], ...over });
  const { names, marks, params } = columnsOf(row);
  await sql(
    `insert into platform.experiments (${names.join(', ')}) values (${marks.join(', ')})`,
    params,
  );
  made.push(row.id);
  for (const total of totals) {
    await sql(
      `insert into platform.experiment_totals
         (test_id, goal, stage, version, source, n, sum, squares, hits)
       values ($1::uuid, $2, 1, $3, $4, $5, $6, $7, $8)`,
      [row.id, ...total],
    );
  }
}

async function draft(over: Partial<TestInput>): Promise<string> {
  const { testId } = await db.transaction((tx) =>
    createPlatformTest(tx, testInput(KIND.key, over), STAFF),
  );
  made.push(testId);
  return testId;
}
/** As the procedure of the staff API starts one. */
async function start(id: string, now = new Date()): Promise<void> {
  const confirm = { codes: [], rev: 1 };
  const forecast = await forecastAhead(id, confirm, now);
  await db.transaction((tx) => startPlatformTest(tx, id, STAFF, confirm, now, forecast));
}
const THREE = {
  versions: [version('first'), version('second'), version('third')],
  shares: { a: 5000, b: 3000, c: 2000 },
};

describe('the baseline of every other goal, and the forecast of a start', () => {
  beforeAll(async () => {
    // Version `a` of the two tests that count: 40 and 60 units, 10 and 15 of which ordered for 2000.
    await plant(ended(40, 30, 10), [
      ['order_value', 'a', 'units', 30, 16_000, 32_000_000, 8],
      ['order_value', 'a', 'import', 10, 4000, 8_000_000, 2],
      ['order_value', 'b', 'units', 80, 1, 1, 1],
      ['order_value:uncut', 'a', 'units', 30, 99_999, 99_999_999, 8],
      ['order_value:missing', 'a', 'units', 5, 0, 0, 0],
      ['other', 'a', 'units', 5, 5, 5, 5],
    ]);
    // Watched, so it took units in until its end; those of its last 48 hours have no result.
    await plant({ ...ended(30, 25, 8), watchFrom: ago(28), winner: 'b' }, [
      ['order_value', 'a', 'units', 60, 30_000, 60_000_000, 15],
      ['order_value', 'b', 'units', 120, 1, 1, 1],
    ]);
    await plant({ ...ended(40, 30, 10), goals: [goal('booked_14d')] }, [
      ['booked_14d', 'a', 'units', 100, 20, 20, 20],
    ]);
    const loud: Parameters<typeof plant>[1] = [
      ['order_value', 'a', 'units', 900, 900_000, 9_000_000_000, 900],
    ];
    await plant(ended(300, 250, 181), loud);
    await plant({}, loud);
    await plant({ ...ended(40, 30, 10), kind: 'standin.other' }, loud);
    await plant({ ...ended(40, 30, 10), goals: [{ ...ORDER, currency: 'SEK' }] }, loud);
  });

  it('reads mean and spread from version a of the ended tests of the kind', async () => {
    // 100 units, 25 of them 2000: mean 500, 1,000,000 less 250,000 is 750,000, its root the spread.
    // 40 + 80 + 60 + 120 = 300 units in 10 and 20 days.
    const got = await baselineOf(KIND.key, 'any', { now: MOMENT, goal: ORDER });
    expect(got).toEqual({
      n: 100,
      mean: 500,
      spread: expect.closeTo(Math.sqrt(750_000), 8),
      hitShare: 0.25,
      capMinor: null,
      uncutCapMinor: null,
      uncutBaseline: null,
      unitsPerDay: expect.closeTo(10, 8),
      littleHistory: false,
    });
  });

  it('a test stopped early: units whose result was not due yet make no day', async () => {
    // A result after 14 days: of 20 days only the units of the first 6 are in the totals, 60 of them.
    const late = goal('late_14d');
    await plant({ ...ended(30, -30, 10), goals: [late] }, [
      ['late_14d', 'a', 'units', 30, 3, 3, 3],
      ['late_14d', 'b', 'units', 30, 3, 3, 3],
    ]);
    const got = await baselineOf(KIND.key, 'any', { now: MOMENT, goal: late });
    expect(got).toMatchObject({ n: 30, unitsPerDay: expect.closeTo(10, 8) });
  });

  it('asks for the winner goal of the kind when none is named, and only in its own home', async () => {
    // No test of this kind measured `chosen_1d`.
    expect(await baselineOf(KIND.key, 'any', { now: MOMENT })).toMatchObject({
      n: 0,
      hitShare: 0,
      unitsPerDay: 0,
      littleHistory: true,
    });
    await expect(baselineOf('nobody', 'any', { now: MOMENT })).rejects.toMatchObject({
      code: 'unknown_kind',
    });
  });

  it('the stored forecast knows hitShare and challengers', async () => {
    const id = await draft({ ...THREE, goals: [ORDER] });
    expect((await readPlatformTest(db, id))?.forecast).toBeNull();
    const now = new Date();
    await start(id, now);
    // `c` has the smallest share: 2000 of the 7000 it has with `a`, so 7 of the 10 units a day.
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
    expect(want.daysFor50).toBeGreaterThan(1);
    const row = await readPlatformTest(db, id);
    expect(row).toMatchObject({ state: 'running', rev: 2 });
    expect(row?.forecast).toEqual({ ...want, codes: [], at: now.toISOString() });
    await settleReports();
    expect(reports).toEqual([]);
  });

  it('a start whose forecast fails still starts, and the failure is reported', async () => {
    const fails = async (over: Partial<TestInput>) => {
      reports.length = 0;
      resetReportThrottle();
      const id = await draft(over);
      await start(id);
      expect(await readPlatformTest(db, id)).toMatchObject({ state: 'running', forecast: null });
      await settleReports();
      expect(reports).toHaveLength(1);
      return reports[0];
    };
    // The rules refuse a share of 2.
    expect(await fails({ goals: [goal('booked_14d', { baseline: 2 })] })).toContain(
      'has no forecast (failed)',
    );
    // A statement fails in the database.
    seam.failing = true;
    expect(await fails({ goals: [ORDER] })).toContain('has no forecast (22012)');
  });

  it('starts that hold every connection of the pool do not wait for each other for ever', async () => {
    const ids = await Promise.all(Array.from({ length: 6 }, () => draft({ goals: [ORDER] })));
    await Promise.all(ids.map((id) => start(id)));
    for (const id of ids) expect((await readPlatformTest(db, id))?.state).toBe('running');
  }, 20_000);

  it('a forecast that gets no answer is given up', async () => {
    const test = platformRow({ kind: KIND.key, goals: [ORDER] });
    expect(await startForecast(test, new Date(), () => new Promise(() => {}), 10)).toBeNull();
    await settleReports();
    expect(reports[0]).toContain('has no forecast (no_answer)');
  });

  it('a goal key that cannot be measured is refused at the start with its path', async () => {
    const shown = { role: 'shown' } as const;
    const id = await draft({
      goals: [ORDER, goal('a:b', shown), goal('y'.repeat(73), shown), goal('y'.repeat(72), shown)],
    });
    await expect(start(id)).rejects.toMatchObject({
      name: 'ExperimentError',
      code: 'invalid',
      issues: [
        { path: 'goals[1].key', code: 'format' },
        { path: 'goals[2].key', code: 'format' },
      ],
    });
    expect(await readPlatformTest(db, id)).toMatchObject({ state: 'draft', rev: 1 });
  });
});
