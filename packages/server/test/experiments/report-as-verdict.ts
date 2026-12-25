// The report as the verdict of `nextMove`: what track TAB3 does with it, and the four tests both report test files
// do it for. Every member has its declared type, nothing is cast, so a name that differs is an error of the types
// (`node autobuild/archive/TAB2/steps/tab2-checks.mjs types packages/server/test/experiments/report-as-verdict.ts`).
import { type Move, type MoveInput, nextMove, type Verdict } from '@erp/experiment-rules';
import type { VersionKey } from '@erp/experiments';
import type { PutTotals, TestReport, TestRow } from '@erp/server/experiments';
import {
  evenly,
  goal,
  money,
  stage,
} from '../../../server-admin/test/experiments/figure-stories/home.ts';

export type Handed = PutTotals['rows'][number];

export function verdictOfReport(report: TestReport): Verdict {
  return {
    state: report.verdict,
    winner: report.winner,
    drop: report.drop,
    leads: report.leads,
    leadsDiffer: report.leadsDiffer,
  };
}

/** The move for a report where the AI may apply, nothing was refused and nothing is switched off. */
export function moveOf(report: TestReport, now: Date, over: Partial<MoveInput> = {}): Move {
  return nextMove({
    state: 'running',
    verdict: verdictOfReport(report),
    mode: 'ai_applies',
    limitsComplete: true,
    applied: null,
    dropped: [],
    returnCode: null,
    refusals: [],
    off: false,
    now: now.toISOString(),
    since: now.toISOString(),
    offMs: 0,
    ...over,
  });
}

/** `n` units of which `hits` chose. */
export const chose = (version: VersionKey, n: number, hits: number, no = 1): Handed => ({
  ...{ goal: 'chosen_1d', stage: no, version, n },
  ...{ sum: hits, squares: hits, hits },
});

/** 40 and 100 of 200: b is ahead by 0.3, which is proven. */
export const AHEAD: readonly Handed[] = [chose('a', 200, 40), chose('b', 200, 100)];

/** b is shown worse, c is open (the working stands in the story FS17). */
export const THREE: Partial<TestRow> = {
  stages: [stage(1, 0, { a: 4000, b: 2000, c: 4000 })],
  versions: (['a', 'b', 'c'] as const).map((key) => ({
    ...{ key, ref: `ref ${key}`, content: null },
    ...{ droppedAt: null, dropCode: null },
  })),
};
export const ONE_WORSE: readonly Handed[] = [
  chose('a', 200, 80),
  chose('b', 100, 5),
  chose('c', 200, 90),
];

/** The figures of the story FS12: b is ahead by 1,020 of 2,600, in the second total by 120 of 5,600 only. */
const PAID: readonly Handed[] = [
  ...(['a', 'b'] as const).flatMap((version) => {
    const [first, second, hits] = {
      a: [[520_000, 3_280_000_000], [1_120_000, 33_280_000_000], 100] as const,
      b: [[724_000, 3_736_000_000], [1_144_000, 24_736_000_000], 160] as const,
    }[version];
    const row = { stage: 1, version, n: 200, hits };
    return [
      { ...row, goal: 'paid_1d', sum: first[0], squares: first[1] },
      { ...row, goal: 'paid_1d:uncut', sum: second[0], squares: second[1] },
    ];
  }),
];

const chosen: Partial<TestRow> = { ...evenly, goals: [goal('chosen_1d')] };
export const MOVES: readonly {
  what: string;
  test: Partial<TestRow>;
  rows: readonly Handed[];
  says: Partial<TestReport>;
  move: Move;
}[] = [
  {
    what: 'a winner',
    test: chosen,
    rows: AHEAD,
    says: { verdict: 'winner', winner: 'b', drop: [], leadsDiffer: false },
    move: { do: 'apply', winner: 'b' },
  },
  {
    what: 'a version to drop',
    test: { ...chosen, ...THREE },
    rows: ONE_WORSE,
    says: { verdict: 'too_early', winner: null, drop: [{ key: 'b', goal: 0 }] },
    move: { do: 'drop', key: 'b', code: 'worse:0' },
  },
  {
    what: 'two leads that differ',
    test: {
      ...evenly,
      goals: [money('paid_1d', { baseline: 2_600, uncutBaseline: 5_600, uncutCapMinor: 40_000 })],
    },
    rows: PAID,
    says: { verdict: 'winner', winner: 'b', drop: [], leadsDiffer: true },
    move: { do: 'wait_for_staff', winner: 'b' },
  },
  {
    what: 'a kind that watches itself',
    test: { ...chosen, watchedBy: 'kind' },
    rows: AHEAD,
    says: { verdict: 'winner', winner: 'b', drop: [], leadsDiffer: false },
    move: { do: 'apply', winner: 'b' },
  },
];
