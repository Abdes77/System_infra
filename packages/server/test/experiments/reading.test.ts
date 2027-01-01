// The pure part both homes of the tests share. The numbers are those of the stories of the figures
// (packages/server-admin/test/experiments/figure-stories), where the working by hand stands.
import { verdictOf } from '@erp/experiment-rules';
import type { Goal, Stage, TestVersion, VersionKey } from '@erp/experiments';
import { describe, expect, it } from 'vitest';
import type { TestRow } from '../../src/experiments/index.ts';
import {
  ASK_AGAIN_MS,
  badGoalKeys,
  closingDetail,
  GIVE_UP_MS,
  goalOrder,
  OWN_SOURCE,
  type ReadingInput,
  readingOf,
  reportFrom,
  SLICE,
  settle,
  sizesToKeep,
  type TotalRow,
  verdictChanged,
  verdictInputOf,
} from '../../src/experiments/index.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const DAY_0 = Date.parse('2026-03-02T00:00:00.000Z');
const at = (day: number, hour = 0): Date => new Date(DAY_0 + day * DAY + hour * HOUR);
const iso = (day: number, hour = 0): string => at(day, hour).toISOString();

const goal = (key: string, over: Partial<Goal> = {}): Goal => ({
  key,
  measure: 'share',
  better: 'more',
  role: 'winner',
  afterHours: 24,
  baseline: 0.2,
  capMinor: null,
  uncutCapMinor: null,
  uncutBaseline: null,
  currency: null,
  tolerance: 0.1,
  ...over,
});
const money = (key: string, over: Partial<Goal> = {}): Goal =>
  goal(key, {
    measure: 'amount',
    baseline: 5_000,
    uncutBaseline: 5_000,
    capMinor: 10_000,
    uncutCapMinor: 50_000,
    currency: 'EUR',
    ...over,
  });

const stage = (no: number, day: number, shares: Stage['shares']): Stage => ({
  no,
  from: iso(day),
  shares,
});
const versionsOf = (stages: readonly Stage[]): TestVersion[] => {
  const keys = new Set(stages.flatMap((s) => Object.keys(s.shares) as VersionKey[]));
  return [...keys]
    .sort()
    .map((key) => ({ key, ref: key, content: null, droppedAt: null, dropCode: null }));
};

/** A running test at 50/50 from day 0, 14 to 60 days, open for units until day 20. */
function testRow(over: Partial<TestRow> = {}): TestRow {
  const stages = over.stages ?? [stage(1, 0, { a: 5000, b: 5000 })];
  return {
    id: 't',
    key: null,
    kind: 'standin.tenant.measured',
    subject: 'x',
    name: 'x',
    delivery: 'drawn',
    watchedBy: 'engine',
    state: 'running',
    versions: versionsOf(stages),
    stages,
    goals: [goal('chosen_1d')],
    forecast: null,
    minDays: 14,
    maxDays: 60,
    limitsRev: null,
    waived: [],
    waivedBy: null,
    waivedRev: null,
    winner: null,
    outcome: null,
    outcomeCode: null,
    origin: 'staff',
    staffId: null,
    startedAt: iso(0),
    intakeUntil: iso(20),
    watchFrom: null,
    watchedUntil: null,
    endedAt: null,
    returnWanted: null,
    rev: 1,
    createdAt: iso(0),
    updatedAt: iso(0),
    ...over,
  };
}

const total = (
  key: string,
  version: VersionKey,
  n: number,
  sum: number,
  { stage: no = 1, squares = sum, hits = sum } = {},
): TotalRow => ({ goal: key, stage: no, version, n, sum, squares, hits });

const measured = { waiting: 0, oldestWaiting: null, newest: iso(3) };

const input = (over: Partial<ReadingInput> = {}): ReadingInput => ({
  test: testRow(),
  totals: [],
  counts: [],
  own: measured,
  now: at(14),
  ...over,
});

describe('the constants', () => {
  it('are those of the rules', () => {
    expect([OWN_SOURCE, SLICE, ASK_AGAIN_MS, GIVE_UP_MS]).toEqual([
      'units',
      500,
      6 * HOUR,
      7 * DAY,
    ]);
  });
});

describe('the order of the goals', () => {
  it('goes by the hours, goals with equal hours as they stand', () => {
    const goals = [goal('third', { afterHours: 72 }), goal('zeta'), goal('alpha')];
    expect(goalOrder(goals).map((g) => g.key)).toEqual(['zeta', 'alpha', 'third']);
    expect(goals[0]?.key).toBe('third');
  });
});

describe('settle', () => {
  const settled = (goals: Goal[], value: number | null | undefined, now = at(1), goalsDone = 0) =>
    settle({ goals, goalsDone, seenAt: iso(0), value, now });

  it('moves a unit on to the hours of the next goal, and to null after the last', () => {
    const goals = [goal('third', { afterHours: 72 }), goal('zeta'), goal('alpha')];
    expect(settled(goals, 1)).toEqual({
      adds: [{ goal: 'zeta', n: 1, sum: 1, squares: 1, hits: 1 }],
      goalsDone: 1,
      dueAt: iso(1),
      bad: false,
    });
    expect(settled(goals, 0, at(1), 1)).toMatchObject({
      adds: [{ goal: 'alpha', n: 1, sum: 0, squares: 0, hits: 0 }],
      dueAt: iso(3),
    });
    expect(settled(goals, 1, at(3), 2)).toMatchObject({ goalsDone: 3, dueAt: null });
    expect(settled(goals, 1, at(3), 3)).toEqual({
      adds: [],
      goalsDone: 3,
      dueAt: null,
      bad: false,
    });
  });

  it('FS02: cuts an amount at capMinor and at uncutCapMinor', () => {
    const rows = [0, 4_000, 10_000, 12_000, 60_000].flatMap(
      (value) => settled([money('paid_1d')], value).adds,
    );
    const sumOf = (key: string) => {
      const of = rows.filter((r) => r.goal === key);
      return (['n', 'sum', 'squares', 'hits'] as const).map((m) =>
        of.reduce((s, r) => s + r[m], 0),
      );
    };
    expect(sumOf('paid_1d')).toEqual([5, 34_000, 316_000_000, 4]);
    expect(sumOf('paid_1d:uncut')).toEqual([5, 76_000, 2_760_000_000, 4]);
  });

  it('both totals hold the same units', () => {
    for (const value of [0, 7, 60_000]) {
      const { adds } = settled([money('paid_1d')], value);
      expect(adds.map((r) => [r.goal, r.n])).toEqual([
        ['paid_1d', 1],
        ['paid_1d:uncut', 1],
      ]);
    }
    // And neither has a unit that is missing.
    expect(settled([money('paid_1d')], null, at(8)).adds.map((r) => r.goal)).toEqual([
      'paid_1d:missing',
    ]);
  });

  it('asks again 6 hours after it asked, and says what is bad', () => {
    const cases: [Goal, number | null | undefined, boolean][] = [
      [goal('s'), null, false],
      [goal('s'), undefined, true],
      [goal('s'), Number.NaN, true],
      [goal('s'), Number.POSITIVE_INFINITY, true],
      [goal('s'), 0.5, true],
      [goal('s'), -1, true],
      [money('m'), 12.5, true],
      [money('m'), -700, true],
    ];
    for (const [g, value, bad] of cases) {
      expect(settled([g], value, at(1, 0.5)), `${value}`).toEqual({
        adds: [],
        goalsDone: 0,
        dueAt: iso(1, 6.5),
        bad,
      });
    }
  });

  it('FS04: null for 7 days after the goal time is missing, and the next goal is read', () => {
    const goals = [money('paid_1d'), goal('stayed_2d', { afterHours: 48 })];
    // 6 days 23 hours after day 1.
    expect(settled(goals, null, at(7, 23))).toMatchObject({ adds: [], goalsDone: 0 });
    expect(settled(goals, null, at(8))).toEqual({
      adds: [{ goal: 'paid_1d:missing', n: 1, sum: 0, squares: 0, hits: 0 }],
      goalsDone: 1,
      dueAt: iso(2),
      bad: false,
    });
    expect(settled(goals, 0.5, at(8)).bad).toBe(true);
    expect(settled(goals, 700, at(8)).adds[0]?.sum).toBe(700);
  });
});

describe('goal keys and sizes', () => {
  it('refuse a key over 72 characters or with a colon', () => {
    const keys = ['x'.repeat(72), 'y'.repeat(73), 'a:b'].map((key) => goal(key));
    expect(badGoalKeys(keys)).toEqual(['y'.repeat(73), 'a:b']);
  });

  it('keep 200, 400, 800 … once each', () => {
    expect(sizesToKeep(199, [])).toEqual([]);
    expect(sizesToKeep(200, [])).toEqual([200]);
    expect(sizesToKeep(200, [200])).toEqual([]);
    expect(sizesToKeep(850, [200])).toEqual([400, 800]);
    expect(sizesToKeep(850, [200, 400, 800])).toEqual([]);
  });
});

/** FS11: two stages; b is 0.3 ahead in each. */
const shareTest = () =>
  testRow({
    stages: [stage(1, 0, { a: 5000, b: 5000 }), stage(2, 5, { a: 8000, b: 2000 })],
    goals: [goal('chosen_1d'), goal('seen_1d', { role: 'shown' })],
  });
const shareTotals = [
  total('chosen_1d', 'a', 100, 10),
  total('chosen_1d', 'b', 100, 40),
  total('chosen_1d', 'a', 160, 48, { stage: 2 }),
  total('chosen_1d', 'b', 40, 24, { stage: 2 }),
  total('seen_1d', 'a', 260, 260),
  total('seen_1d', 'b', 140, 0),
];

describe('a share', () => {
  const share = (over: Partial<ReadingInput> = {}) =>
    input({ test: shareTest(), totals: shareTotals, ...over });

  it('FS11: too early, then a winner, and what it waits for', () => {
    const empty = reportFrom(share({ totals: [], now: at(7) }));
    expect(empty).toMatchObject({ verdict: 'too_early', waitingFor: 'units', settledUntil: null });
    expect(empty.units).toEqual({ a: 0, b: 0 });

    const open = reportFrom(share({ now: at(13, 12) }));
    expect(open).toMatchObject({ verdict: 'too_early', winner: null, days: 13.5, drop: [] });
    expect(open).toMatchObject({ waitingFor: 'days', units: { a: 260, b: 140 } });
    expect(open.leads.b).toMatchObject({ units: 400, enough: true, uncutLead: null });
    expect(open.leads.b?.lead).toBeCloseTo(0.3, 3);
    expect(open.leads.b?.low).toBeCloseTo(0.1353, 3);
    expect(open.leads.b?.high).toBeCloseTo(0.4647, 3);

    const over = reportFrom(share());
    expect(over).toMatchObject({ verdict: 'winner', winner: 'b', waitingFor: null, days: 14 });
  });

  it('FS11: a rate over 6, 7, 14, 20 and 21 days', () => {
    const rateTest = testRow({
      goals: [goal('clicked', { measure: 'rate' })],
      delivery: 'outside',
      minDays: 7,
      maxDays: 21,
    });
    const rows = (times: number) =>
      (['a', 'b'] as const).map((v) => {
        const hits = (v === 'a' ? 9 : 18) * times;
        return total('clicked', v, 90 * times, hits);
      });
    const rate = (times: number, now: Date) =>
      readingOf(input({ test: rateTest, own: null, totals: rows(times), now })).verdict;
    expect(rate(2, at(14)).state).toBe('too_early');
    expect(rate(2, at(20, 23)).state).toBe('too_early');
    expect(rate(2, at(21))).toMatchObject({ state: 'undecided', winner: null, drop: [] });
    expect(rate(3, at(6, 23)).state).toBe('too_early');
    expect(rate(3, at(7))).toMatchObject({ state: 'winner', winner: 'b' });
    expect(verdictInputOf(input({ test: rateTest }))).toBeNull();
  });

  it('a rate of at most 6 days waits for its end; 7 and 28 days are judged', () => {
    const rows = [total('clicked', 'a', 270, 27), total('clicked', 'b', 270, 54)];
    const rate = (maxDays: number, day: number) => {
      const test = testRow({
        goals: [goal('clicked', { measure: 'rate' })],
        delivery: 'outside',
        minDays: 1,
        maxDays,
      });
      return readingOf(input({ test, own: null, totals: rows, now: at(day) })).verdict.state;
    };
    expect([rate(6, 5), rate(6, 6)]).toEqual(['too_early', 'undecided']);
    expect([rate(7, 6), rate(7, 7)]).toEqual(['too_early', 'winner']);
    expect([rate(28, 6), rate(28, 7)]).toEqual(['too_early', 'winner']);
  });
});

/** FS12: the amounts, b ahead in the first total; `hidden` turns the second one against it. */
const paid = money('paid_1d', { baseline: 2_600, uncutBaseline: 5_600, uncutCapMinor: 40_000 });
const paidTotals = (hidden = false) => {
  const row = (key: string, v: VersionKey, values: [number, number][]) => {
    const sum = values.reduce((s, [n, y]) => s + n * y, 0);
    const squares = values.reduce((s, [n, y]) => s + n * y * y, 0);
    const n = values.reduce((s, [count]) => s + count, 0);
    const hits = values.reduce((s, [count, y]) => s + (y ? count : 0), 0);
    return total(key, v, n, sum, { squares, hits });
  };
  const both = (v: VersionKey, zero: number, mid: number, big: number) => [
    row('paid_1d', v, [
      [zero, 0],
      [mid, 4_000],
      [big, 10_000],
    ]),
    row('paid_1d:uncut', v, [
      [zero, 0],
      [mid, 4_000],
      [big, 40_000],
    ]),
  ];
  return [...both('a', 100, 80, 20), ...(hidden ? both('b', 40, 150, 10) : both('b', 40, 146, 14))];
};

describe('an amount', () => {
  const amount = (over: Partial<ReadingInput> = {}, state: Partial<TestRow> = {}) =>
    input({ test: testRow({ goals: [paid], ...state }), totals: paidTotals(), ...over });

  it('FS12: a winner whose two leads differ, and waiting for staff', () => {
    const report = reportFrom(
      amount({ own: { ...measured, newest: iso(3, 18) } }, { state: 'waits', winner: 'b' }),
    );
    expect(report).toMatchObject({ state: 'waits', verdict: 'winner', winner: 'b' });
    expect(report).toMatchObject({ leadsDiffer: true, waitingFor: 'staff' });
    expect(report.settledUntil).toBe(iso(3).slice(0, 10));
    expect(report.leads.b?.lead).toBeCloseTo(1_020, 0);
    expect(report.leads.b?.uncutLead).toBeCloseTo(120, 0);
  });

  it('FS12: no winner when the second total says the opposite, undecided when complete', () => {
    const hidden = (now: Date) => reportFrom(amount({ totals: paidTotals(true), now }));
    expect(hidden(at(15))).toMatchObject({ verdict: 'too_early', leadsDiffer: false });
    expect(hidden(at(20))).toMatchObject({ verdict: 'undecided', waitingFor: null });
  });

  it('settles up to the day before the oldest unit that waits, and says nothing before the first', () => {
    const waiting = { waiting: 1, oldestWaiting: iso(2, 3), newest: iso(3, 18) };
    expect(reportFrom(amount({ own: waiting })).settledUntil).toBe(iso(1).slice(0, 10));
    expect(reportFrom(amount({ own: waiting, totals: [] })).settledUntil).toBeNull();
    expect(reportFrom(amount({ own: null })).settledUntil).toBeNull();
    const none = { waiting: 0, oldestWaiting: null, newest: null };
    expect(reportFrom(amount({ own: none })).settledUntil).toBeNull();
    expect(reportFrom(input({ totals: shareTotals })).settledUntil).toBeNull();
  });
});

describe('missing units and complete', () => {
  /** FS13: 194 units each with a result; `gone` never came. */
  const rows = (gone: number, units = 194) => [
    total('chosen_1d', 'a', units, 40),
    total('chosen_1d', 'b', units, 100),
    total('chosen_1d:missing', 'a', gone / 2, 0),
    total('chosen_1d:missing', 'b', gone / 2, 0),
    total('seen_1d:missing', 'a', 200, 0),
  ];
  const test = testRow({
    goals: [goal('chosen_1d'), goal('seen_1d', { role: 'shown' })],
    intakeUntil: iso(16),
  });
  const read = (gone: number, now: Date, waiting = 0, units = 194) =>
    input({ test, totals: rows(gone, units), own: { ...measured, waiting }, now });

  it('FS13: more than 2 % missing gives no winner', () => {
    const open = reportFrom(read(12, at(15)));
    expect(open).toMatchObject({ verdict: 'too_early', winner: null, units: { a: 194, b: 194 } });
    expect(open.missing).toEqual({ chosen_1d: 12, seen_1d: 200 });
    expect(open.leads.b?.low).toBeCloseTo(0.16, 3);
    expect(readingOf(read(12, at(15))).tooManyMissing).toBe(true);
    expect(reportFrom(read(12, at(16), 1))).toMatchObject({
      verdict: 'too_early',
      waitingFor: 'results',
    });
    expect(reportFrom(read(12, at(16)))).toMatchObject({
      verdict: 'undecided',
      winner: null,
      waitingFor: null,
    });
    // 8 of 400 are 2 %, which is not more.
    const few = read(8, at(15), 0, 196);
    expect(readingOf(few).tooManyMissing).toBe(false);
    expect(reportFrom(few)).toMatchObject({ verdict: 'winner', winner: 'b' });
  });

  it('is complete when intake is over and no unit waits', () => {
    expect(readingOf(read(0, at(15, 23))).complete).toBe(false);
    expect(readingOf(read(0, at(16))).complete).toBe(true);
    expect(readingOf(read(0, at(16), 1)).complete).toBe(false);
    // Results handed in: nothing to wait for.
    expect(readingOf({ ...read(0, at(16)), own: null }).complete).toBe(true);
  });
});

/** FS14: c came into use on day 8. */
const watchedRow = (over: Partial<TestRow> = {}) => {
  const stages = [stage(1, 0, { a: 4000, b: 2000, c: 4000 }), stage(2, 8, { a: 5000, c: 5000 })];
  const guard = (key: string) => goal(key, { role: 'guard', better: 'less', baseline: 0.1 });
  return testRow({
    stages,
    versions: versionsOf(stages),
    goals: [money('paid_1d'), guard('refund_1d'), guard('complaint_1d')],
    minDays: 10,
    state: 'watching',
    winner: 'c',
    watchFrom: iso(8),
    ...over,
  });
};
const paidRow = (key: string, v: VersionKey, stageNo: number, [sum, squares]: [number, number]) =>
  total(key, v, 200, sum, { stage: stageNo, squares, hits: 200 });
/** Before day 8 nothing is cut; since then the second total holds more than the first. */
const watchedTotals = [
  ...(['paid_1d', 'paid_1d:uncut'] as const).flatMap((key) => [
    paidRow(key, 'a', 1, [400_000, 800_000_000]),
    paidRow(key, 'c', 1, [1_800_000, 16_200_000_000]),
  ]),
  paidRow('paid_1d', 'a', 2, [1_360_000, 9_760_000_000]),
  paidRow('paid_1d', 'c', 2, [1_040_000, 6_560_000_000]),
  paidRow('paid_1d:uncut', 'a', 2, [1_760_000, 21_760_000_000]),
  paidRow('paid_1d:uncut', 'c', 2, [1_120_000, 8_320_000_000]),
  total('complaint_1d', 'a', 200, 20),
  total('complaint_1d', 'a', 200, 20, { stage: 2 }),
  total('complaint_1d', 'c', 200, 20, { stage: 2 }),
];
const watchedCounts = [
  { stage: 1, units: 200, counts: { a: 80, b: 40, c: 80 } },
  { stage: 2, units: 200, counts: { a: 100, c: 100 } },
];

describe('watching', () => {
  const watched = (over: Partial<TestRow> = {}, now = at(14, 12)) =>
    input({ test: watchedRow(over), totals: watchedTotals, counts: watchedCounts, now });

  it('watching sees only stages after watch_from', () => {
    const rules = verdictInputOf(watched());
    expect(rules?.stages.map((s) => s.shares)).toEqual([{ a: 5000, c: 5000 }]);
    expect(rules?.days).toBe(6.5);
    // A stage that begins in the moment of `watch_from` counts.
    expect(verdictInputOf(watched({ watchFrom: iso(0) }))?.stages).toHaveLength(2);
  });

  it('watching leaves out a stage whose clock ran ahead of the winner that followed it, and none of its own', () => {
    const [a, c] = [
      { a: 4000, b: 2000, c: 4000 },
      { a: 1000, c: 9000 },
    ];
    const mine = (days: number[], watchFrom: string) =>
      verdictInputOf(
        watched({ stages: days.map((day, i) => stage(i + 1, day, i === 0 ? a : c)), watchFrom }),
      )?.stages.map((s) => s.shares);
    // The winner came on day 8; the stage before it says day 9, and so does its own.
    expect(mine([9, 9], iso(8))).toEqual([c]);
    expect(mine([9, 9, 10], iso(8))).toEqual([c, c]);
    // Its own began with it: a second one at the same moment is new shares.
    expect(mine([0, 8, 8], iso(8))).toEqual([c, c]);
    expect(mine([0, 8, 9, 9], iso(8))).toEqual([c, c, c]);
    // A drop between the two begins at that same moment, and is not the winner's.
    expect(mine([9, 9, 9], iso(8))).toEqual([c]);
    expect(mine([9, 9, 9, 10], iso(8))).toEqual([c, c]);
    // New shares by a clock that is right came after the one that ran ahead.
    expect(mine([0, 10, 7, 8], iso(8))).toEqual([c]);
  });

  it('watching filters all four places', () => {
    const rules = verdictInputOf(watched());
    expect(rules).toMatchObject({ watching: true, challengers: ['c'], complete: false });
    expect(rules?.stages).toHaveLength(1);
    expect(rules?.uncut).toHaveLength(1);
    expect(rules?.guards.map((g) => g.stages.length)).toEqual([1, 1]);
    expect(rules?.drawnCounts).toEqual([
      { shares: { a: 5000, c: 5000 }, counts: { a: 100, c: 100 } },
    ]);
    const all = verdictInputOf(watched({ state: 'running' }));
    expect(all).toMatchObject({ watching: false, challengers: ['b', 'c'], days: 14.5 });
    expect([all?.stages.length, all?.uncut?.length, all?.drawnCounts.length]).toEqual([2, 2, 2]);
    expect(all?.guards.map((g) => g.stages.length)).toEqual([2, 2]);
  });

  it('FS14: c is worse by what came after day 8 alone', () => {
    const report = reportFrom(watched());
    expect(report).toMatchObject({ state: 'watching', verdict: 'no_better', winner: null });
    expect(report.drop).toEqual([{ key: 'c', goal: 0 }]);
    expect(Object.keys(report.leads)).toEqual(['c']);
    expect(report.leads.c?.lead).toBeCloseTo(-1_600, 0);
    expect(report.leads.c?.uncutLead).toBeCloseTo(-3_200, 0);
    expect(report.days).toBe(6.5);
    const running = reportFrom(watched({ state: 'running' }));
    expect(running).toMatchObject({ verdict: 'winner', winner: 'c', leadsDiffer: true });
    expect(running.leads.c?.lead).toBeCloseTo(2_700, 0);
  });

  it('an ended test that was watched is read as at its end, with and without its closing event', () => {
    const over = { state: 'ended', outcome: 'returned', endedAt: iso(14, 12) } as const;
    const before = reportFrom(watched());
    const stands = { ...before, state: 'ended', outcome: 'returned', waitingFor: null };
    const ended = watched(over, at(40));
    expect(verdictInputOf(ended)).toEqual(verdictInputOf(watched()));
    expect(reportFrom(ended)).toEqual(stands);

    const gone = { waiting: 0, oldestWaiting: null, newest: null };
    const closing = { event: 'figures_closed', detail: closingDetail(ended) } as const;
    expect(closing.detail).toMatchObject({ state: 'no_better', winner: null, days: 6.5 });
    expect(reportFrom({ ...ended, own: gone, closed: closing })).toEqual(stands);
    // The units were deleted first: the verdict kept while the winner was watched.
    const { verdict: state, winner, drop, leadsDiffer } = before;
    const newest = { event: 'verdict', detail: { state, winner, drop, leadsDiffer } } as const;
    expect(reportFrom({ ...ended, own: gone, closed: newest })).toEqual({
      ...stands,
      settledUntil: null,
    });
  });

  it('leaves out a guard of measure rate and keeps the order of the others', () => {
    const goals = [
      goal('w'),
      goal('tries', { role: 'guard', measure: 'rate' }),
      goal('g', { role: 'guard', baseline: 0.3 }),
    ];
    const rules = verdictInputOf(input({ test: testRow({ goals }) }));
    expect(rules?.guards.map((g) => g.goal.baseline)).toEqual([0.3]);
  });
});

describe('a broken split', () => {
  it('FS15: is told by the kept counts, and waits for nothing', () => {
    const counts = [{ stage: 1, units: 400, counts: { a: 240, b: 160 } }];
    expect(reportFrom(input({ counts, now: at(2) }))).toMatchObject({
      verdict: 'broken',
      winner: null,
      drop: [],
      waitingFor: null,
    });
    expect(reportFrom(input({ now: at(2) })).verdict).toBe('too_early');
  });
});

/** FS16: stopped on day 5; every unit gives the same, so b is proven ahead. */
describe('an ended test', () => {
  const b = money('paid_2d', { afterHours: 48, baseline: 6_000, uncutBaseline: 6_000 });
  const rows = (['paid_2d', 'paid_2d:uncut'] as const).flatMap((key) => [
    total(key, 'a', 100, 400_000, { squares: 1_600_000_000, hits: 100 }),
    total(key, 'b', 100, 800_000, { squares: 6_400_000_000, hits: 100 }),
  ]);
  const ended = testRow({
    goals: [b],
    state: 'ended',
    outcome: 'stopped',
    endedAt: iso(5),
  });
  const units = { waiting: 1, oldestWaiting: iso(4), newest: iso(4) };
  const gone = { waiting: 0, oldestWaiting: null, newest: null };
  const read = (over: Partial<ReadingInput>) =>
    input({ test: ended, totals: rows, own: units, now: at(20), ...over });
  const stands = { verdict: 'too_early', winner: null, days: 5, waitingFor: null };

  it('FS16: is read at its end, on day 5 and on day 20', () => {
    for (const now of [at(5), at(20)]) {
      expect(reportFrom(read({ now }))).toMatchObject({ ...stands, outcome: 'stopped' });
    }
    expect(verdictInputOf(read({}))).toMatchObject({ days: 5, complete: false, watching: false });
  });

  it('FS16: takes what figures_closed holds, after its units are gone too', () => {
    const detail = closingDetail(read({}));
    expect(detail).toEqual({
      state: 'too_early',
      winner: null,
      drop: [],
      leadsDiffer: false,
      days: 5,
      complete: false,
      settledUntil: iso(3).slice(0, 10),
    });
    const closed = { event: 'figures_closed', detail } as const;
    const report = reportFrom(read({ own: gone, closed, now: at(40) }));
    expect(report).toMatchObject({ ...stands, settledUntil: iso(3).slice(0, 10) });
    expect(report.leads.b?.lead).toBeCloseTo(4_000, 3);
    expect(report.units).toEqual({ a: 100, b: 100 });
    expect(readingOf(read({ own: gone, closed })).complete).toBe(false);
  });

  it('takes the newest verdict when the units are gone before the figures were closed', () => {
    const detail = { state: 'too_early', winner: null, drop: [], leadsDiffer: false };
    const closed = { event: 'verdict', detail } as const;
    const report = reportFrom(read({ own: gone, closed, now: at(40) }));
    expect(report).toMatchObject({ ...stands, settledUntil: null });
    // While the units are there the figures are worked out.
    const old = { ...closed, detail: { ...detail, state: 'broken' } };
    expect(reportFrom(read({ closed: old })).verdict).toBe('too_early');
    expect(reportFrom(read({ own: gone, closed: old })).verdict).toBe('broken');
    expect(reportFrom(read({ own: null, closed: old })).verdict).toBe('broken');
  });
});

/** FS17: b worse, c not shown. */
describe('a drop', () => {
  const stages = [stage(1, 0, { a: 4000, b: 2000, c: 4000 })];
  const totals = [
    total('chosen_1d', 'a', 200, 80),
    total('chosen_1d', 'b', 100, 5),
    total('chosen_1d', 'c', 200, 90),
  ];
  const read = (dropped: VersionKey[], day = 3) => {
    const versions = versionsOf(stages).map((v) =>
      dropped.includes(v.key) ? { ...v, droppedAt: iso(day), dropCode: 'x' } : v,
    );
    return input({ test: testRow({ stages, versions }), totals, now: at(day, 10) });
  };

  it('a dropped version leaves the challengers and stays in the stages', () => {
    const rules = verdictInputOf(read(['b']));
    expect(rules?.challengers).toEqual(['c']);
    expect(rules?.stages[0]?.shares).toEqual({ a: 4000, b: 2000, c: 4000 });
    expect(rules?.stages[0]?.totals.b).toMatchObject({ n: 100, sum: 5 });
    // The bound of a test that began with two.
    expect(rules && verdictOf(rules).leads.c?.low).toBeCloseTo(-0.1283, 3);
  });

  it('FS17: brings another verdict although no total changed', () => {
    const first = readingOf(read([])).verdict;
    expect(first.drop).toEqual([{ key: 'b', goal: 0 }]);
    const second = readingOf(read(['b'])).verdict;
    expect(second).toMatchObject({ state: 'too_early', drop: [] });
    expect(Object.keys(second.leads)).toEqual(['c']);
    const third = readingOf(read(['b', 'c'], 4)).verdict;
    expect(third).toMatchObject({ state: 'no_better', drop: [], leads: {} });
    expect(reportFrom(read(['b', 'c'], 4)).waitingFor).toBeNull();

    expect(verdictChanged(null, first)).toBe(true);
    const kept = (v: typeof first) => ({
      leadsDiffer: v.leadsDiffer,
      drop: v.drop.map((d) => ({ goal: d.goal, key: d.key })),
      winner: v.winner,
      state: v.state,
    });
    // The order of the members, as a database gives them back, says nothing.
    expect(verdictChanged(kept(first), first)).toBe(false);
    expect(verdictChanged(kept(first), second)).toBe(true);
    expect(verdictChanged(kept(second), third)).toBe(true);
    expect(verdictChanged(kept(second), { ...second, winner: 'c' })).toBe(true);
    expect(verdictChanged(kept(second), { ...second, leadsDiffer: true })).toBe(true);
    expect(verdictChanged(kept(first), { ...first, drop: [{ key: 'b', goal: 1 }] })).toBe(true);
  });
});

describe('a draft', () => {
  it('has no days and waits for units', () => {
    const test = testRow({ state: 'draft', startedAt: null, intakeUntil: null });
    expect(reportFrom(input({ test }))).toMatchObject({
      verdict: 'too_early',
      days: 0,
      waitingFor: 'units',
    });
  });
});
