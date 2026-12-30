// What the stories FS01 to FS07 cannot show of a slice of the platform (TAB2S03a): many slices at once, a
// connection that is cut, a kind that fails, a visitor who signs up or a test that ends in the middle, and
// which tests are measured first.
//
// erp_test is shared: the kind of each test here is this file's own, so `dueTests` sees no other file's tests.
import { randomUUID } from 'node:crypto';
import { type AuthDb, authDb, platformApi, type Row, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { DueUnit, Goal } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  addsOfSlice,
  askKind,
  defineTestKind,
  measuredKinds,
  type Reader,
  type SettledUnit,
  type TestKind,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { storedPlatformTest } from '../../../server/test/experiments/platform-tests.ts';
import { standIns } from '../../../server/test/experiments/stand-in-kinds.ts';
import { dueTests, measurePlatformSlice, stopPlatformTest } from '../../src/experiments/index.ts';
import {
  at,
  crowd,
  evenly,
  goal,
  iso,
  money,
  type PlannedUnit,
  planned,
  stage,
} from './figure-stories/home.ts';
import { dbWith, deleteFigures, meeting, plantUnits, totalsOf } from './figures-platform-home.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

type Measure = NonNullable<TestKind['measure']>;

const db = authDb('admin');
const RUN = randomUUID().slice(0, 8);
const KEY = `standin.measure.r${RUN}`;
const LATER = at(3);

/** What the kind of this file does when it is asked; each test sets its own. */
let measure: Measure;
const all =
  (value: number | null): Measure =>
  async (_read, _goal, units) =>
    new Map(units.map(({ unit }) => [unit, value]));

const KIND: TestKind = {
  ...standIns().platform,
  key: KEY,
  measure: (...args) => measure(...args),
};
const UNMEASURED: TestKind = { ...standIns().platform, key: `${KEY}.handed` };

const made: string[] = [];
async function open(
  units: readonly PlannedUnit[],
  over: Parameters<typeof storedPlatformTest>[0] = {},
): Promise<string> {
  const id = newId();
  await storedPlatformTest({
    id,
    ...evenly,
    kind: KEY,
    goals: [goal('chosen_1d')],
    ...over,
  });
  made.push(id);
  if (units.length > 0) await plantUnits(id, units);
  return id;
}

const asOwner = <R extends Row>(text: string, params: unknown[] = []): Promise<R[]> =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const unitRow = async (testId: string, unit: string) => {
  const [row] = await db.query<{ done: number; due: Date | null; counted: boolean }>(
    `select goals_done as done, due_at as due, counted from platform.experiment_units
      where test_id = $1::uuid and unit = $2`,
    [testId, unit],
  );
  return row && { ...row, due: row.due?.toISOString() ?? null };
};
/** Goal, stage, version, n, sum. */
const inShort = async (testId: string) =>
  (await totalsOf(testId)).map((r) => [r.goal, r.stage, r.version, r.n, r.sum]);

/** A signup: the visitor's version goes over to the person. */
const takeOver = (conn: SqlRunner, testId: string, visitor: string, person: string) =>
  conn.query<{ version: string; added: boolean }>(
    'select version, added from platform_api.experiment_unit_note($1, $2, $3, null, null, null, $4)',
    [testId, `user:${person}`, visitor, person],
  );

const reports: string[] = [];

beforeAll(() => {
  defineTestKind(KIND);
  defineTestKind(UNMEASURED);
});
beforeEach(() => {
  measure = all(1);
  reports.length = 0;
  resetReportThrottle();
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    reports.push(init.body);
    return new Response();
  });
});
afterEach(async () => {
  await settleReports();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await deleteFigures(made.splice(0));
});
afterAll(() => {
  removeTestKindForTests(KIND.key);
  removeTestKindForTests(UNMEASURED.key);
});

describe('slices at once', () => {
  it('two over 1,000 units count each unit once, in 20 rounds without a deadlock', async () => {
    // Up to eight rows of totals a slice; both goals are due at the same moment.
    const goals = [money('paid_1d'), goal('stayed_1d', { role: 'guard' })];
    const stages = [stage(1, 0, { a: 5000, b: 5000 }), stage(2, 1, { a: 5000, b: 5000 })];
    measure = async (_read, { key }, units) =>
      new Map(units.map(({ unit }) => [unit, key === 'paid_1d' ? 7 : 1]));
    for (let round = 0; round < 20; round += 1) {
      const units = [
        ...crowd('ab', 250, { from: at(0) }),
        ...crowd('ab', 250, { from: at(0), stage: 2 }),
      ];
      const id = await open(units, { goals, stages });
      let settled = 0;
      for (let turn = 0; turn < 20 && settled < 2000; turn += 1) {
        const two = await Promise.all([
          measurePlatformSlice(id, LATER),
          measurePlatformSlice(id, LATER),
        ]);
        settled += two[0].settled + two[1].settled;
      }
      expect(settled).toBe(2000);
      const rows = [1, 2].flatMap((no) => ['a', 'b'].map((version) => [no, version, 250]));
      expect(await inShort(id)).toEqual([
        ...rows.map((row) => ['paid_1d', ...row, 1750]),
        ...rows.map((row) => ['paid_1d:uncut', ...row, 1750]),
        ...rows.map((row) => ['stayed_1d', ...row, 250]),
      ]);
      expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 0, asked: 0 });
    }
  }, 120_000);

  it('20 of 10 units that overlap: a unit another one settled adds nothing', async () => {
    const id = await open(crowd('ab', 100, { from: at(0) }));
    // The first 20 are asked before one of them writes, so all have read the same ten units.
    const together = meeting(20);
    measure = async (...args) => {
      await together();
      return all(1)(...args);
    };
    let settled = 0;
    let inVain = 0;
    for (let round = 0; round < 20 && settled < 200; round += 1) {
      const slices = await Promise.all(
        Array.from({ length: 20 }, () => measurePlatformSlice(id, LATER, { size: 10 })),
      );
      if (round === 0) expect(slices.map((slice) => slice.asked)).toEqual(Array(20).fill(10));
      settled += slices.reduce((n, slice) => n + slice.settled, 0);
      inVain += slices.reduce((n, slice) => n + slice.asked - slice.settled, 0);
    }
    expect(inVain).toBeGreaterThanOrEqual(20);
    expect(settled).toBe(200);
    expect(await inShort(id)).toEqual([
      ['chosen_1d', 1, 'a', 100, 100],
      ['chosen_1d', 1, 'b', 100, 100],
    ]);
  }, 60_000);

  it('a unit that was postponed by the faster one is not counted by the slower one', async () => {
    const unit = planned('a', iso(0));
    const id = await open([unit]);
    // The slower slice asks first and answers last, and it has a value where the other had none.
    measure = async (...args) => {
      measure = all(null);
      expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 0, postponed: 1 });
      return all(1)(...args);
    };
    expect(await measurePlatformSlice(id, LATER)).toEqual({
      settled: 0,
      postponed: 0,
      asked: 1,
      more: false,
    });
    expect(await inShort(id)).toEqual([]);
    // 6 hours after day 3.
    expect(await unitRow(id, unit.unit)).toMatchObject({ done: 0, due: iso(3, 6) });
  });

  it('a unit whose next goal is due at the same moment gets no value of the goal before', async () => {
    const unit = planned('a', iso(0));
    const goals = [goal('chosen_1d'), goal('stayed_1d', { role: 'guard' })];
    const id = await open([unit], { goals });
    // The faster slice is through before the slower one writes: only `goals_done` tells the difference.
    measure = async (...args) => {
      measure = all(1);
      expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 1 });
      return all(1)(...args);
    };
    expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 0, asked: 1 });
    expect(await unitRow(id, unit.unit)).toMatchObject({ done: 1, due: iso(1) });
    expect(await inShort(id)).toEqual([['chosen_1d', 1, 'a', 1, 1]]);
  });
});

it('a connection cut between the totals and the units leaves neither', async () => {
  const units = crowd('ab', 5, { from: at(0) });
  const id = await open(units);
  let cut = 0;
  const cutting = dbWith((tx, work) =>
    work({
      async query(text, params) {
        if (/^\s*update/.test(text)) {
          // The totals are written, and seen by this transaction alone.
          const [own] = await tx.query<{ n: number; pid: number }>(
            `select count(*)::int as n, pg_backend_pid() as pid
               from platform.experiment_totals where test_id = $1::uuid`,
            [id],
          );
          expect(own?.n).toBe(2);
          await asOwnRole('select pg_terminate_backend($1::int)', [own?.pid]);
          cut += 1;
        }
        return tx.query(text, params);
      },
    }),
  );
  await expect(measurePlatformSlice(id, LATER, { db: cutting })).rejects.toThrow();
  // The slice may hear of the cut before the call that made it has its answer.
  await expect.poll(() => cut).toBe(1);
  expect(await inShort(id)).toEqual([]);
  expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 10 });
  expect(await inShort(id)).toEqual([
    ['chosen_1d', 1, 'a', 5, 5],
    ['chosen_1d', 1, 'b', 5, 5],
  ]);
});

/** On a connection beside the pool, as the role of the pool. */
const asOwnRole = (text: string, params: unknown[]) =>
  withConn('admin', 'platform', (c) => c.query(text, params));

describe('a kind', () => {
  /** The error of a slice, and that nothing of it was written. */
  async function failed(limitMs?: number): Promise<unknown> {
    const unit = planned('a', iso(0));
    const id = await open([unit]);
    const error = await measurePlatformSlice(id, LATER, { ...(limitMs && { limitMs }) }).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(await inShort(id)).toEqual([]);
    expect(await unitRow(id, unit.unit)).toMatchObject({ done: 0, due: iso(1) });
    return error;
  }

  it('that throws writes nothing; the error names the kind and not what the kind said', async () => {
    const wrong: Measure[] = [
      async () => {
        throw new RangeError('someone@example.com owes 12');
      },
      () => {
        throw new RangeError('someone@example.com owes 12');
      },
      async () => undefined as never,
    ];
    for (const one of wrong) {
      measure = one;
      const error = await failed();
      expect(error).toMatchObject({ code: 'measure_failed', detail: { kind: KEY } });
      expect(`${error} ${(error as Error).stack}`).not.toContain('someone');
    }
  });

  it('that is too slow writes nothing, also when it answers later', async () => {
    let answered: Promise<unknown> = Promise.resolve();
    measure = (...args) => {
      const late = new Promise((resolve) => setTimeout(resolve, 200)).then(() => all(1)(...args));
      answered = late;
      return late;
    };
    expect(await failed(50)).toMatchObject({ code: 'no_answer', detail: { kind: KEY } });
    await answered;
    expect((await totalsOf(made[0] as string)).length).toBe(0);
  });

  it('that names strangers adds nothing for them, and what it does not name is reported', async () => {
    const [named, unnamed] = [planned('a', iso(0)), planned('b', iso(0))];
    const id = await open([named, unnamed]);
    const other = planned('b', iso(0));
    const ofAnother = await open([other]);
    measure = async () =>
      new Map([
        [named.unit, 1],
        [other.unit, 1],
        ['visitor:nobody', 1],
      ]);
    const seen: unknown[] = [];
    const spied = measure;
    measure = async (read, asked, units) => {
      seen.push(read.scope, asked.key, units);
      return spied(read, asked, units);
    };
    expect(await measurePlatformSlice(id, LATER)).toEqual({
      settled: 1,
      postponed: 1,
      asked: 2,
      more: false,
    });
    expect(await inShort(id)).toEqual([['chosen_1d', 1, 'a', 1, 1]]);
    expect(await inShort(ofAnother)).toEqual([]);
    expect(await unitRow(ofAnother, other.unit)).toMatchObject({ done: 0, due: iso(1) });
    // The kind gets the reader of the platform, the goal, and of a unit what `DueUnit` names.
    expect(seen.slice(0, 2)).toEqual(['platform', 'chosen_1d']);
    expect(seen[2]).toContainEqual({ ...named, userId: null, stage: undefined });
    await settleReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain('(bad_value)');
    expect(reports[0]).not.toContain(unnamed.unit);
  });

  it('is not asked for a test with a goal key that cannot be measured, which is reported', async () => {
    const asked = vi.fn(all(1));
    measure = asked;
    const id = await open([planned('a', iso(0))], { goals: [goal('chosen:1d')] });
    expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 0, asked: 0 });
    expect(asked).not.toHaveBeenCalled();
    await settleReports();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain(id);
    expect(reports[0]).toContain('(goal_key)');
  });

  it('is not asked for a test that is none, is over, or whose results are handed in', async () => {
    const asked = vi.fn(all(1));
    measure = asked;
    const over = { state: 'ended', outcome: 'stopped', endedAt: iso(2) } as const;
    const ids = [
      newId(),
      'no id',
      await open([planned('a', iso(0))], over),
      await open([planned('a', iso(0))], { kind: UNMEASURED.key }),
      await open([planned('a', iso(0))], { kind: `${KEY}.unknown` }),
    ];
    for (const id of ids) {
      const none = { settled: 0, postponed: 0, asked: 0, more: false };
      expect(await measurePlatformSlice(id, LATER)).toEqual(none);
    }
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('a visitor who signs up while being measured', () => {
  const visitor = planned('b', iso(0));
  const once = [['chosen_1d', 1, 'b', 1, 1]];

  it('before the write: is answered at once, and only the person counts', async () => {
    const id = await open([visitor]);
    const person = newId();
    // The kind answers only when the signup is through: one that waited for the slice would hang here.
    measure = async (...args) => {
      expect(await takeOver(db, id, visitor.unit, person)).toEqual([{ version: 'b', added: true }]);
      return all(1)(...args);
    };
    expect(await measurePlatformSlice(id, LATER, { limitMs: 5_000 })).toMatchObject({
      settled: 0,
      postponed: 0,
      asked: 1,
    });
    expect(await inShort(id)).toEqual([]);
    expect(await unitRow(id, visitor.unit)).toEqual({ done: 0, due: null, counted: false });

    measure = all(1);
    expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 1 });
    expect(await inShort(id)).toEqual(once);
    expect(await unitRow(id, `user:${person}`)).toEqual({ done: 1, due: null, counted: true });
    expect(await measurePlatformSlice(id, LATER)).toMatchObject({ asked: 0 });
  });

  it('while the slice writes: the person has the result already', async () => {
    const id = await open([visitor]);
    const person = newId();
    let signup: Promise<unknown> = Promise.resolve();
    const slow = dbWith((tx, work) =>
      work({
        async query(text, params) {
          if (/^\s*update/.test(text)) {
            // The visitor's row is locked now: the signup waits for these last two statements.
            signup = withConn('admin', 'platform', async (c) => {
              const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
              waiting(own?.pid ?? 0);
              return takeOver(c, id, visitor.unit, person);
            });
            const pid = await waits;
            await vi.waitFor(async () => {
              const [row] = await tx.query<{ blocked: boolean }>(
                'select cardinality(pg_blocking_pids($1::int)) > 0 as blocked',
                [pid],
              );
              expect(row?.blocked).toBe(true);
            }, 5_000);
          }
          return tx.query(text, params);
        },
      }),
    );
    let waiting: (pid: number) => void = () => {};
    const waits = new Promise<number>((resolve) => {
      waiting = resolve;
    });
    expect(await measurePlatformSlice(id, LATER, { db: slow })).toMatchObject({ settled: 1 });
    expect(await signup).toEqual([{ version: 'b', added: true }]);
    expect(await inShort(id)).toEqual(once);
    expect(await unitRow(id, `user:${person}`)).toEqual({ done: 1, due: null, counted: true });
    expect(await measurePlatformSlice(id, LATER)).toMatchObject({ asked: 0 });
    expect(await inShort(id)).toEqual(once);
  });

  it('whose signup is not committed yet is passed by, not waited for', async () => {
    const id = await open([visitor, planned('a', iso(0))]);
    const person = newId();
    await db.transaction(async (tx) => {
      await takeOver(tx, id, visitor.unit, person);
      expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 1, asked: 2 });
    });
    expect(await inShort(id)).toEqual([['chosen_1d', 1, 'a', 1, 1]]);
    expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 1, asked: 1 });
    expect(await inShort(id)).toEqual([['chosen_1d', 1, 'a', 1, 1], ...once]);
  });
});

describe('a test that ends', () => {
  const stop = (conn: SqlRunner, id: string) =>
    stopPlatformTest(
      conn,
      id,
      { outcome: 'stopped', code: 'by_hand' },
      { origin: 'staff', staffId: newId() },
      LATER,
    );
  const unit = planned('a', iso(0));

  it('while its kind is asked gets nothing more', async () => {
    const id = await open([unit]);
    measure = async (...args) => {
      await db.transaction((tx) => stop(tx, id));
      return all(1)(...args);
    };
    expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 0, postponed: 0 });
    expect(await inShort(id)).toEqual([]);
    expect(await unitRow(id, unit.unit)).toMatchObject({ done: 0, due: iso(1) });
  });

  it('while a slice writes waits for it, and sees what it added', async () => {
    const id = await open([unit]);
    let ended: Promise<unknown> = Promise.resolve();
    const slow = dbWith((tx, work) =>
      work({
        async query(text, params) {
          if (/^\s*update/.test(text)) {
            ended = db.transaction(async (other) => {
              await stop(other, id);
              return inShort(id);
            });
            // Long enough for a stop that would not wait.
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
          return tx.query(text, params);
        },
      }),
    );
    expect(await measurePlatformSlice(id, LATER, { db: slow })).toMatchObject({ settled: 1 });
    expect(await ended).toEqual([['chosen_1d', 1, 'a', 1, 1]]);
  });

  it('and is not committed yet is waited for, and then nothing is added', async () => {
    const id = await open([unit]);
    let slice: ReturnType<typeof measurePlatformSlice> | undefined;
    await db.transaction(async (tx) => {
      await stop(tx, id);
      slice = measurePlatformSlice(id, LATER);
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(await slice).toMatchObject({ settled: 0, postponed: 0, asked: 1 });
    expect(await inShort(id)).toEqual([]);
  });
});

it('a unit due at a part of a millisecond is measured', async () => {
  const unit = planned('a', iso(0));
  const id = await open([unit]);
  await asOwner(
    `update platform.experiment_units
        set seen_at = seen_at + interval '123 microseconds', due_at = due_at + interval '123 microseconds'
      where test_id = $1::uuid`,
    [id],
  );
  expect(await measurePlatformSlice(id, at(1))).toMatchObject({ asked: 0 });
  expect(await measurePlatformSlice(id, LATER)).toMatchObject({ settled: 1 });
});

describe('the tests that are measured first', () => {
  it('are those that wait longest, of kinds that have `measure`', async () => {
    expect(measuredKinds('platform')).toContain(KEY);
    expect(measuredKinds('platform')).not.toContain(UNMEASURED.key);
    expect(measuredKinds('tenant')).not.toContain(KEY);

    const first = await open([planned('a', iso(1)), planned('a', iso(0, 5))]);
    const second = await open([planned('a', iso(0, 6))], { state: 'waits' });
    const third = await open([planned('a', iso(0, 7))], { state: 'watching' });
    // Not due, not counted, over, without a unit.
    await open([planned('a', iso(2, 1))]);
    await open([planned('a', iso(0), { counted: false })]);
    await open([planned('a', iso(0))], { state: 'ended', outcome: 'stopped', endedAt: iso(2) });
    await open([]);
    expect(await dueTests(LATER, 10)).toEqual([first, second, third]);
    expect(await dueTests(LATER, 2)).toEqual([first, second]);
    expect(await dueTests(LATER, 2, { except: [first] })).toEqual([second, third]);
    // Due on day 1 at 05:00.
    expect(await dueTests(at(1, 5), 10)).toEqual([first]);
    expect(await dueTests(at(1, 4, 59), 10)).toEqual([]);
  });

  it('100 open tests nobody measures, all due longer, do not keep a measurable one out', async () => {
    const id = await open([planned('a', iso(1))]);
    for (let i = 0; i < 100; i += 1) {
      const kind = i % 2 === 0 ? UNMEASURED.key : `${KEY}.unknown`;
      await open([planned('a', iso(0))], { kind });
    }
    expect(await dueTests(LATER, 10)).toEqual([id]);
  }, 60_000);

  it('are found by the index of due units among 100,000', async () => {
    const id = await open([], {
      goals: [goal('chosen_1d'), goal('stayed_1d', { role: 'guard' })],
    });
    // In a transaction that is rolled back, so that no other test meets these rows.
    await withConn('migrator', 'platform', async (conn) => {
      await conn.query('begin');
      await conn.query(
        `insert into platform.experiment_units
           (test_id, unit, version, stage, share, seen_at, due_at, goals_done)
         select $1::uuid, 'visitor:' || i, 'a', 1, 5000, $2::timestamptz,
                $2::timestamptz + i * interval '1 second', i % 2
           from generate_series(1, 100000) i`,
        [id, iso(1)],
      );
      await conn.query('analyze platform.experiment_units');
      const asked: [text: string, params: readonly unknown[]][] = [];
      const recording: AuthDb = {
        query: (text, params = []) => {
          asked.push([text, params]);
          return conn.query(text, params);
        },
        transaction: (fn) => fn(recording),
      };
      const plans = async () => {
        const found: string[] = [];
        for (const [text, params] of asked.splice(0)) {
          if (!/due_at <=/.test(text)) continue;
          const rows = await conn.query<{ 'QUERY PLAN': string }>(`explain ${text}`, params);
          found.push(rows.map((row) => row['QUERY PLAN']).join('\n'));
        }
        return found;
      };

      expect(await dueTests(LATER, 10, { db: recording })).toEqual([id]);
      const [ofTests] = await plans();
      expect(ofTests).toContain('experiment_units_due_idx');
      expect(ofTests).not.toContain('Seq Scan on experiment_units');

      const slice = await measurePlatformSlice(id, at(5), { db: recording });
      expect(slice).toEqual({ settled: 500, postponed: 0, asked: 500, more: true });
      const [ofUnits] = await plans();
      expect(ofUnits?.match(/experiment_units_due_idx/g)).toHaveLength(2);
      expect(ofUnits).not.toContain('Seq Scan on experiment_units');
      await conn.query('rollback');
    });
  }, 60_000);
});

describe('what both homes share', () => {
  const reader: Reader = { scope: 'platform', platform: platformApi('admin') };
  const due = (unit: string): DueUnit => ({ unit, seenAt: iso(0), userId: null, version: 'a' });
  const ask = (asked: Goal, given: Record<string, unknown>) => {
    measure = async () => new Map(Object.entries(given)) as Map<string, number | null>;
    return askKind(KIND, reader, asked, ['one', 'two', 'three', 'four', 'five'].map(due));
  };

  it('a value that cannot be one is null and bad, null alone is not bad', async () => {
    const share = await ask(goal('chosen_1d'), { one: 1, two: 0.5, three: null, four: '1' });
    expect([...share.values.values()]).toEqual([1, null, null, null, null]);
    // `two`, `four`, and `five`, which is not named.
    expect(share.bad).toBe(3);
    const amount = await ask(money('paid_1d'), {
      one: 12.5,
      two: -1,
      three: Infinity,
      four: 0,
      five: 9,
    });
    expect([...amount.values.values()]).toEqual([null, null, null, 0, 9]);
    expect(amount.bad).toBe(3);
  });

  it('adds one row per goal, stage and version, in the order of the key', () => {
    const add = (key: string, sum: number) => ({
      goal: key,
      n: 1,
      sum,
      squares: sum * sum,
      hits: 1,
    });
    const settled = (no: number, version: 'a' | 'b', adds: SettledUnit['adds']): SettledUnit => ({
      unit: newId(),
      stage: no,
      version,
      adds,
      goalsDone: 1,
      dueAt: null,
    });
    const units = [
      settled(10, 'a', [add('z', 1), add('B', 2)]),
      settled(2, 'b', [add('z', 3)]),
      settled(2, 'a', []),
      settled(2, 'b', [add('z', 4)]),
      settled(2, 'a', [add('z', 5)]),
    ];
    const rows = addsOfSlice(units);
    expect(rows).toEqual([
      { goal: 'B', stage: 10, version: 'a', n: 1, sum: 2, squares: 4, hits: 1 },
      { goal: 'z', stage: 2, version: 'a', n: 1, sum: 5, squares: 25, hits: 1 },
      { goal: 'z', stage: 2, version: 'b', n: 2, sum: 7, squares: 25, hits: 2 },
      { goal: 'z', stage: 10, version: 'a', n: 1, sum: 1, squares: 1, hits: 1 },
    ]);
    expect(addsOfSlice([...units].reverse())).toEqual(rows);
    expect(addsOfSlice([])).toEqual([]);
  });
});
