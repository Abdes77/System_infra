// Figures as a kind hands them in, for the cases of both homes in which the watch decides by the stored ones
// (watch.test.ts, tenant-watch.test.ts). Tests of `old`, `new` and `third`, versions `a`, `b` and `c`.
import type { VersionKey } from '@erp/experiments';
import type { TestRow } from '@erp/server/experiments';
import { goal, money } from '../../../server-admin/test/experiments/figure-stories/home.ts';
import { chose, type Handed } from './report-as-verdict.ts';

const DAY = 86_400_000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();

/** Runs for five days, four more than it needs; a second goal guards. */
export const fiveDays = (over: Partial<TestRow> = {}): Partial<TestRow> => ({
  startedAt: daysAgo(5),
  stages: [{ no: 1, from: daysAgo(5), shares: { a: 4000, b: 3000, c: 3000 } }],
  goals: [goal('chosen_1d'), goal('complained_1d', { role: 'guard', better: 'less' })],
  minDays: 1,
  ...over,
});

/** `b` is ahead by 0.3, which is proven; `c` is as `a`. */
export const B_WINS: readonly Handed[] = [
  chose('a', 200, 40),
  chose('b', 200, 100),
  chose('c', 200, 40),
];
/** Nobody is ahead, and nothing is proven. */
export const NOBODY_WINS: readonly Handed[] = (['a', 'b', 'c'] as const).map((version) =>
  chose(version, 200, 40),
);
/** What came since the winner `b` is in use: one in ten chose, of `a` one in two. */
export const B_WORSE_SINCE: readonly Handed[] = [chose('a', 200, 100, 2), chose('b', 200, 20, 2)];

const complained = (version: VersionKey, n: number, hits: number): Handed => ({
  ...chose(version, n, hits),
  goal: 'complained_1d',
});
/** Nobody chooses otherwise, but of `b` half complain. */
export const B_ANNOYS: readonly Handed[] = [
  ...NOBODY_WINS,
  complained('a', 200, 10),
  complained('b', 200, 100),
  complained('c', 200, 10),
];

/** Four units with the value 1 have four squares: the rules refuse this figure. */
export const IMPOSSIBLE = (stage: number): Handed => ({
  ...chose('b', 4, 4, stage),
  squares: 1,
});

/** Paid amounts: `b` is far ahead, but the second total of the same units, which was not cut, is not there. */
export const HALF_HANDED_IN = {
  test: { goals: [money('paid_1d', { baseline: 2_600, uncutBaseline: 5_600 })] },
  rows: (['a', 'b', 'c'] as const).map((version): Handed => {
    const paid = version === 'b' ? 160 : 100;
    const row = { goal: 'paid_1d', stage: 1, version, n: 200, hits: paid };
    return { ...row, sum: paid * 5_000, squares: paid * 25_000_000 };
  }),
};
