// What a kind says it measured before any test (TAB4S03d): each way an answer cannot be used, at its
// border, and the forecast that is made from one that can. No database and no clock.
import { forecast } from '@erp/experiment-rules';
import type { Goal } from '@erp/experiments';
import { describe, expect, it } from 'vitest';
import { seeded } from '../../../../ads-signals/test/random.ts';
import { figuresOfSample, figuresOfTotals } from '../../../src/experiments/baseline.ts';
import {
  forecastOfPast,
  type PastFigures,
  type PastWindow,
  pastFigures,
  pastWindow,
} from '../../../src/experiments/propose/past.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = new Date('2026-12-30T09:15:00.000Z');
const SHARE: Goal = {
  key: 'chosen_1d',
  measure: 'share',
  better: 'more',
  role: 'winner',
  afterHours: 24,
  baseline: 0.1,
  capMinor: null,
  uncutCapMinor: null,
  uncutBaseline: null,
  currency: null,
  tolerance: 0.1,
};
const AMOUNT: Goal = {
  ...SHARE,
  key: 'paid_1d',
  measure: 'amount',
  baseline: 200,
  capMinor: 1_000,
  uncutCapMinor: 4_000,
  uncutBaseline: 250,
  currency: 'EUR',
};
const windowOf = (goal: Goal) => pastWindow(goal, NOW) as PastWindow;
/** ISO time, `days` before the end of the goal's window. */
const before = (days: number, goal = SHARE) =>
  new Date(windowOf(goal).until.getTime() - days * DAY).toISOString();
/** 500 units in 30 days, of which 100 chose. */
const share = (over: Partial<PastFigures> = {}): PastFigures => ({
  ...{ n: 500, sum: 100, squares: 100, hits: 100 },
  ...{ from: before(30), until: before(0) },
  ...over,
});
/** 500 units in 30 days: 60 paid 1,000, 40 paid 500. */
const amount = (over: Partial<PastFigures> = {}): PastFigures =>
  share({ sum: 80_000, squares: 70_000_000, ...over });
const read = (answer: unknown, goal = SHARE) =>
  pastFigures(answer as PastFigures | null, goal, windowOf(goal));
const USED = { figures: expect.any(Object) };

describe('what a kind is asked for', () => {
  it('are the last 180 days up to the youngest unit with a result', () => {
    expect(pastWindow({ ...SHARE, afterHours: 720 }, NOW)).toEqual({
      from: new Date('2026-07-03T09:15:00.000Z'),
      until: new Date('2026-11-30T09:15:00.000Z'),
      rows: 5_000,
    });
  });
  it.each([180 * 24, 9_000, 1e15])('is nothing when results take %d hours', (afterHours) => {
    expect(pastWindow({ ...SHARE, afterHours }, NOW)).toBeNull();
  });
});

describe('an answer that can be used', () => {
  it('gives the figures of its totals, with `n` a day', () => {
    expect(read(share())).toEqual({
      figures: figuresOfTotals({ n: 500, sum: 100, squares: 100, hits: 100 }, 500 / 30),
    });
    expect(read(amount(), AMOUNT)).toEqual({
      figures: figuresOfTotals({ n: 500, sum: 80_000, squares: 7e7, hits: 100 }, 500 / 30),
    });
  });

  it('counts a part of a day as a day', () => {
    const answer = share({ n: 5_000, from: before(0.1) });
    expect(read(answer)).toMatchObject({ figures: { unitsPerDay: 5_000 } });
    expect(read({ ...answer, from: before(0) })).toMatchObject({ figures: { unitsPerDay: 5_000 } });
  });

  it('equals the figures of its sample, 1,000 times', () => {
    const random = seeded(4331);
    for (let i = 0; i < 1_000; i += 1) {
      const n = random.between(50, 400);
      const days = random.between(7, 150);
      const times = { from: before(days), until: before(0) };
      const hits = random.between(1, 99);
      const chosen = Array.from({ length: n }, () => (random.chance(hits) ? 1 : 0));
      // One of each, so that they are never all equal.
      chosen.splice(0, 2, 0, 1);
      const totals = (values: readonly number[]) => ({
        n,
        sum: values.reduce((sum, value) => sum + value, 0),
        squares: values.reduce((sum, value) => sum + value ** 2, 0),
        hits: values.filter((value) => value !== 0).length,
      });
      expect(read({ ...totals(chosen), ...times })).toEqual({
        figures: figuresOfSample('share', chosen, n / days),
      });

      const paid = chosen.map((value) => value * random.between(1, 90_000));
      const sample = figuresOfSample('amount', paid, n / days);
      const capMinor = sample.capMinor as number;
      const cut = paid.map((value) => Math.min(value, capMinor));
      const got = read({ ...totals(cut), ...times }, { ...AMOUNT, capMinor });
      if (!('figures' in got)) throw new Error(got.none);
      expect(got.figures.n).toBe(sample.n);
      expect(got.figures.hitShare).toBe(sample.hitShare);
      expect(got.figures.mean / sample.mean).toBeCloseTo(1, 9);
      expect(got.figures.spread / sample.spread).toBeCloseTo(1, 7);
    }
  });
});

describe('an answer that cannot be used', () => {
  it('is `absent` when it is null', () => {
    expect(read(null)).toEqual({ none: 'absent' });
  });

  it('is `stale` when its newest unit came more than 30 days before the end of the window', () => {
    const border = share({ from: before(60), until: before(30) });
    expect(read(border)).toEqual(USED);
    const older = new Date(Date.parse(border.until) - 1).toISOString();
    expect(read({ ...border, until: older })).toEqual({ none: 'stale' });
  });

  it('has its age from the end of the window and not from now', () => {
    const goal = { ...SHARE, afterHours: 720 };
    const ago = (days: number, ms = 0) => new Date(NOW.getTime() - days * DAY - ms).toISOString();
    const answer = share({ from: ago(90), until: ago(31) });
    expect(read(answer, goal)).toEqual(USED);
    expect(read({ ...answer, until: ago(60) }, goal)).toEqual(USED);
    expect(read({ ...answer, until: ago(60, 1) }, goal)).toEqual({ none: 'stale' });
  });

  it.each([
    ['no unit', share({ n: 0, sum: 0, squares: 0, hits: 0 }), SHARE],
    ['no result', share({ sum: 0, squares: 0, hits: 0 }), SHARE],
    ['only hits', share({ n: 500, sum: 500, squares: 500, hits: 500 }), SHARE],
    ['one amount', amount({ sum: 500_000, squares: 5e8, hits: 500 }), AMOUNT],
    // 5,000 times 87,654,321, whose square no number holds exactly.
    [
      'one large amount',
      amount({
        n: 5e3,
        sum: 5e3 * 87_654_321,
        squares: 5e3 * 87_654_321 ** 2 * (1 + 4e-16),
        hits: 5e3,
      }),
      { ...AMOUNT, capMinor: 1e8 },
    ],
  ])('is `zero` with %s', (_what, answer, goal) => {
    expect(read(answer, goal)).toEqual({ none: 'zero' });
  });
  it('is not `zero` with one hit, or one that is none', () => {
    expect(read(share({ sum: 1, squares: 1, hits: 1 }))).toEqual(USED);
    expect(read(share({ sum: 499, squares: 499, hits: 499 }))).toEqual(USED);
  });

  it('is `few` under 50 units', () => {
    expect(read(share({ n: 50, sum: 9, squares: 9, hits: 9 }))).toEqual(USED);
    expect(read(share({ n: 49, sum: 9, squares: 9, hits: 9 }))).toEqual({ none: 'few' });
  });
  it('is `few` under 7 days, unless it holds all rows that may be read', () => {
    expect(read(share({ from: before(7) }))).toEqual(USED);
    const later = new Date(Date.parse(before(7)) + 1).toISOString();
    expect(read(share({ from: later }))).toEqual({ none: 'few' });
    expect(read(share({ from: before(5), n: 5_000 }))).toEqual(USED);
    expect(read(share({ from: before(5), n: 4_999 }))).toEqual({ none: 'few' });
  });

  const { n: _n, ...withoutN } = share();
  const { until: _until, ...withoutUntil } = share();
  it.each<[string, unknown, Goal?]>([
    ['nothing', undefined],
    ['a text', 'SECRET'],
    ['a list', [500, 100, 100, 100]],
    ['no `n`', withoutN],
    ['no `until`', withoutUntil],
    ['another member', { ...share(), name: 'SECRET' }],
    ['`littleHistory`, which is not the kind’s to say', { ...share(), littleHistory: false }],
    ['a figure as text', { ...share(), n: '500' }],
    ['no number', share({ sum: Number.NaN })],
    ['an endless one', share({ squares: Number.POSITIVE_INFINITY })],
    ['one below 0', share({ sum: -100 })],
    ['a part of a unit', share({ n: 500.5 })],
    ['a part of a hit', share({ sum: 100.5, squares: 100.5, hits: 100.5 })],
    ['more hits than units', share({ n: 99 })],
    ['a share whose sum differs', share({ sum: 99 })],
    ['a share whose squares differ', share({ squares: 101 })],
    ['a share whose hits differ', share({ hits: 101 })],
    // 100 results with the sum 80,000 have squares from 64,000,000 on.
    ['squares too small for the sum', amount({ squares: 63_999_999 }), AMOUNT],
    ['squares without a sum', amount({ sum: 0 }), AMOUNT],
    ['a sum without hits', amount({ hits: 0 }), AMOUNT],
    ['hits without a sum', amount({ sum: 0, squares: 0 }), AMOUNT],
    // With no result over 1,000 they are at most 80,000,000.
    ['an amount over the cap', amount({ squares: 80_000_001 }), AMOUNT],
    ['a unit from before the window', share({ from: before(179.001) })],
    ['a unit that has no result yet', share({ until: before(-0.001) })],
    ['an end before the start', share({ from: before(1), until: before(2) })],
    ['a time that is none', share({ from: '2026-13-01T00:00:00.000Z' })],
    ['a time without its zone', share({ from: before(30).replace('Z', '') })],
    ['a time of another type', { ...share(), from: new Date(before(30)) }],
  ])('is `malformed` with %s', (_what, answer, goal = SHARE) => {
    expect(read(answer, goal)).toEqual({ none: 'malformed' });
  });
  it('is not `malformed` at the borders of these', () => {
    expect(read(amount({ squares: 64_000_001 }), AMOUNT)).toEqual(USED);
    expect(read(amount({ squares: 80_000_000 }), AMOUNT)).toEqual(USED);
    expect(read(share({ from: before(179), until: before(0) }))).toEqual(USED);
  });
});

describe('the forecast from past figures', () => {
  const EIGHTY = { a: 8_000, b: 2_000 };
  const figuresOf = (hits: number) =>
    figuresOfTotals({ n: 6_000, sum: hits, squares: hits, hits }, 200);
  const days = (baseline: number, hits: number) =>
    forecast({
      goal: { measure: 'share', better: 'more', baseline, tolerance: 0.1, uncutBaseline: null },
      spread: figuresOf(hits).spread,
      ...{ share: 0.2, unitsPerDay: 200, afterHours: 24, challengers: 1 },
    });

  it.each([
    ['the mean is what the goal expects', 0.1, 600],
    ['the goal expects ten times the mean', 0.5, 300],
    ['the mean is ten times what the goal expects', 0.05, 3_000],
  ])('is the longer of the two when %s', (_what, baseline, hits) => {
    const goal = { ...SHARE, baseline };
    const got = forecastOfPast(goal, figuresOf(hits), EIGHTY, NOW);
    const [own, past] = [days(baseline, hits), days(hits / 6_000, hits)];
    const isLess = baseline < hits / 6_000;
    expect(got).toEqual({ ...(isLess ? own : past), codes: [], at: NOW.toISOString() });
    for (const lead of ['daysFor20', 'daysFor50'] as const) {
      expect(got[lead]).toBeGreaterThanOrEqual(own[lead] ?? Number.NaN);
      expect(got[lead]).toBeGreaterThanOrEqual(past[lead] ?? Number.NaN);
    }
    // Days and codes alone leave it, and the goal is what it was.
    expect(goal).toEqual({ ...SHARE, baseline });
  });

  it('has no days when one of the two has none', () => {
    const slow = { ...figuresOf(6), unitsPerDay: 5 };
    expect(forecastOfPast({ ...SHARE, baseline: 0.5 }, slow, EIGHTY, NOW).daysFor50).toBeNull();
    expect(days(0.5, 6).daysFor50).not.toBeNull();
    expect(forecastOfPast({ ...SHARE, baseline: 0 }, figuresOf(600), EIGHTY, NOW)).toMatchObject({
      daysFor20: null,
      daysFor50: null,
    });
  });
});
