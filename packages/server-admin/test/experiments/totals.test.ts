// What the stories FS08 to FS10 cannot show of totals handed in on the platform (TAB2S04b): every refusal
// alone, calls at once, a test that ends in the middle, and the digits that are stored.
import { authDb, type Row, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import type { PutTotals, TestRow } from '@erp/server/experiments';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  clicked,
  DRAFT,
  GOOD,
  HANDED_TEST,
  MIXED,
  paid,
  REFUSED,
  rowsOf,
} from '../../../server/test/experiments/handed-totals.ts';
import { storedPlatformTest } from '../../../server/test/experiments/platform-tests.ts';
import { putPlatformTotals, stopPlatformTest } from '../../src/experiments/index.ts';
import { goal, iso } from './figure-stories/home.ts';
import { deleteFigures, totalsOf } from './figures-platform-home.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const db = authDb('admin');
const made: string[] = [];
afterAll(() => deleteFigures(made));

async function open(over: Partial<TestRow> = {}): Promise<string> {
  const id = newId();
  await storedPlatformTest({ ...HANDED_TEST, id, ...over });
  made.push(id);
  return id;
}
const put = (testId: string, over: Partial<PutTotals> = {}) =>
  db.transaction((tx) =>
    putPlatformTotals(tx, { testId, source: 'all', seq: 5, rows: GOOD, ...over }),
  );
const stored = async (testId: string) => totalsOf(testId);
const as = (source: string, rows: PutTotals['rows']) =>
  expect.arrayContaining(rows.map((row) => ({ ...row, source })));
async function holds(testId: string, rows: PutTotals['rows'], source = 'all') {
  const now = await stored(testId);
  expect(now).toHaveLength(rows.length);
  expect(now).toEqual(as(source, rows));
}
const asOwner = <R extends Row>(text: string, params: unknown[]): Promise<R[]> =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** Resolves once a call waits for a lock that the transaction of `pid` holds. */
async function someoneWaitsFor(pid: number): Promise<void> {
  await expect
    .poll(
      async () => {
        const [row] = await asOwner<{ n: number }>(
          'select count(*)::int as n from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
          [pid],
        );
        return row?.n;
      },
      { timeout: 10_000 },
    )
    .toBe(1);
}
const pidOf = async (tx: SqlRunner): Promise<number> => {
  const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
  return row?.pid as number;
};

describe('a call that is refused writes nothing', () => {
  it.each(REFUSED)('$what', async ({ over, issues }) => {
    const id = await open();
    await put(id);
    await expect(put(id, { seq: 9, ...over })).rejects.toMatchObject({
      name: 'ExperimentError',
      code: 'invalid',
      issues,
    });
    await holds(id, GOOD);
    // Its `seq` was not kept either.
    await put(id, { seq: 6, rows: rowsOf(6) });
    await holds(id, rowsOf(6));
  });

  it('of a test nobody knows, and of one that is not open', async () => {
    for (const id of [newId(), 'no id']) {
      await expect(put(id), id).rejects.toMatchObject({ code: 'not_found' });
    }
    const over = { state: 'ended', outcome: 'stopped', endedAt: iso(2) } as const;
    for (const id of [await open(over), await open(DRAFT)]) {
      await expect(put(id)).rejects.toMatchObject({ code: 'wrong_state' });
      expect(await stored(id)).toEqual([]);
    }
  });

  it('of a test whose goal has a key that is the second total of another', async () => {
    const id = await open({ goals: [goal('a:uncut')] });
    await expect(put(id, { rows: [] })).rejects.toMatchObject({
      issues: [{ path: 'goals', code: 'format' }],
    });
    expect(await stored(id)).toEqual([]);
  });

  it('and leaves the transaction of its caller usable', async () => {
    const id = await open();
    await db.transaction(async (tx) => {
      const input = { testId: id, source: 'all', seq: 1, rows: GOOD };
      await expect(putPlatformTotals(tx, { ...input, source: '' })).rejects.toThrow();
      await putPlatformTotals(tx, input);
    });
    await holds(id, GOOD);
  });
});

describe('the seq', () => {
  it('an equal one sets the rows again, twice the same and corrected; a lower one changes nothing', async () => {
    const id = await open();
    const day = 20261223;
    await put(id, { seq: day });
    await put(id, { seq: day });
    await holds(id, GOOD);
    const corrected = [clicked('a', 90, 9), clicked('b', 80, 8, { stage: 2 })];
    await put(id, { seq: day, rows: corrected });
    await holds(id, corrected);
    await put(id, { seq: day - 1 });
    await holds(id, corrected);
  });

  it('of a source without rows is remembered, by one row of no units', async () => {
    const id = await open();
    await put(id, { seq: 7 });
    await put(id, { seq: 8, rows: [] });
    const none = clicked('a', 0, 0);
    await holds(id, [none]);
    await put(id, { seq: 7 });
    await holds(id, [none]);
    await put(id, { seq: 9 });
    await holds(id, GOOD);
  });

  it('is the highest after ten calls at once', async () => {
    for (let round = 0; round < 5; round += 1) {
      const id = await open();
      await Promise.all(MIXED.map((seq) => put(id, { seq, rows: rowsOf(seq) })));
      await holds(id, rowsOf(10));
    }
  });

  it('that is lower waits for the first call of its source, and then changes nothing', async () => {
    const id = await open();
    let late: Promise<void> | undefined;
    await db.transaction(async (tx) => {
      await putPlatformTotals(tx, { testId: id, source: 'all', seq: 5, rows: GOOD });
      // Another source does not wait.
      await put(id, { source: 'other', seq: 1, rows: [] });
      late = put(id.toUpperCase(), { seq: 4, rows: rowsOf(4) });
      await someoneWaitsFor(await pidOf(tx));
    });
    await late;
    expect((await stored(id)).filter((row) => row.source === 'all')).toEqual(as('all', GOOD));
    expect(await stored(id)).toHaveLength(4);
  });
});

it('a test that ends while a call waits for it is not open any more', async () => {
  const id = await open();
  let late: Promise<unknown> | undefined;
  await db.transaction(async (tx) => {
    const why = { outcome: 'stopped', code: 'by_hand' } as const;
    await stopPlatformTest(tx, id, why, { origin: 'kind' });
    late = put(id).catch((error) => error);
    await someoneWaitsFor(await pidOf(tx));
  });
  expect(await late).toMatchObject({ code: 'wrong_state' });
  expect(await stored(id)).toEqual([]);
});

it('stores every digit, and leaves what the engine counted itself', async () => {
  const id = await open();
  await asOwner(
    `insert into platform.experiment_totals
       (test_id, goal, stage, version, source, n, sum, squares, hits)
     values ($1::uuid, 'clicked', 1, 'a', 'units', 3, 2, 2, 2)`,
    [id],
  );
  const most = Number.MAX_SAFE_INTEGER;
  const rows = paid('b', most, 1).map((row) => ({ ...row, squares: 2 ** 80 }));
  const source = '\u{1F600}'.repeat(60);
  // Of tries only `n` and `hits` are read, so their squares may be left at 0 (design part 43, 10.3).
  const tried = clicked('b', 1, 1, { goal: 'tried', sum: 0.1, squares: 0 });
  await put(id, { source, seq: most, rows: [...rows, tried] });
  const text = await asOwner(
    `select source = 'units' as own, goal, n::text, sum::text, squares::text, hits::text, seq::text
       from platform.experiment_totals where test_id = $1::uuid order by own desc, goal`,
    [id],
  );
  const amount = {
    own: false,
    n: '9007199254740991',
    sum: '9007199254740991',
    squares: '1208925819614629174706176',
    hits: '9007199254740991',
    seq: '9007199254740991',
  };
  expect(text).toEqual([
    { own: true, goal: 'clicked', n: '3', sum: '2', squares: '2', hits: '2', seq: '0' },
    { ...amount, goal: 'paid' },
    { ...amount, goal: 'paid:uncut' },
    { ...amount, goal: 'tried', n: '1', sum: '0.1', squares: '0', hits: '1' },
  ]);
});
