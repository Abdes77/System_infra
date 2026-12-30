// What came of a test, in plain words (autobuild: TAB4S06a). The 16 cases of `result-cases.json`
// and one small case for every sentence they do not reach. No database.
import { readFileSync } from 'node:fs';
import { nextMove } from '@erp/experiment-rules';
import { resetReportThrottle } from '@erp/jobs/testing';
import {
  type ReadingInput,
  reportFrom,
  type TestRow,
  type TotalRow,
} from '@erp/server/experiments';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import en from '../../src/experiments/locales/en.json' with { type: 'json' };
import {
  fillCounted,
  fillText,
  type ResultInput,
  resultText,
  setResultKeyListenerForTests,
} from '../../src/experiments/result-text.ts';

interface Case {
  id: number;
  about: string;
  expected: string;
  input: ResultInput & { now: string };
}
const cases = JSON.parse(
  readFileSync(new URL('./result-cases.json', import.meta.url), 'utf8'),
) as Case[];

const reached = new Set<string>();
setResultKeyListenerForTests((key) => reached.add(key));
afterAll(() => setResultKeyListenerForTests(null));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetReportThrottle();
});

/** A non-breaking space counts as a space. */
const plain = (text: string): string => text.replace(/[\u00a0\u202f]/g, ' ');
const told = (input: ResultInput, lang?: string): string =>
  plain(
    resultText(input, lang)
      .map((line) => line.text)
      .join(' '),
  );
const codes = (input: ResultInput): string[] => resultText(input).map((line) => line.code);

const inputOf = (id: number): ResultInput & { now: string } =>
  structuredClone((cases.find((c) => c.id === id) as Case).input);

interface How {
  now: string;
  counts?: ReadingInput['counts'];
  /** Counted units whose result is still to come. */
  waiting?: number;
}

/** The reading a case leaves out, as the home of a test would hand it to `reportFrom`. */
function reading(
  test: TestRow,
  figures: readonly TotalRow[],
  until: string | null,
  how: How,
): ReadingInput {
  return {
    test,
    totals: figures,
    counts: how.counts ?? [],
    own: {
      waiting: how.waiting ?? 0,
      oldestWaiting: null,
      newest: until === null ? null : `${until}T12:00:00.000Z`,
    },
    now: new Date(how.now),
  };
}

/** What was decided on, as TAB4S06b works it out from the same reading. */
function decidedOf(test: TestRow, figures: readonly TotalRow[], until: string | null) {
  const from = test.watchFrom as string;
  const stages = test.stages.filter((s) => Date.parse(s.from) < Date.parse(from));
  const before = new Set(stages.map((s) => s.no));
  const then: TestRow = {
    ...test,
    state: 'waits',
    outcome: null,
    endedAt: null,
    watchFrom: null,
    stages,
    versions: test.versions.map((v) =>
      v.droppedAt !== null && Date.parse(v.droppedAt) >= Date.parse(from)
        ? { ...v, droppedAt: null }
        : v,
    ),
  };
  const totals = figures.filter((f) => before.has(f.stage));
  return reportFrom(reading(then, totals, until, { now: from }));
}

/** Case `id`, changed, with the reports `reportFrom` answers for what it then holds. */
function vary(
  id: number,
  change: {
    test?: Partial<TestRow>;
    figures?: (figures: TotalRow[]) => TotalRow[];
    apply?: ResultInput['apply'];
    unit?: ResultInput['unit'];
    until?: string;
  } & Partial<How> = {},
): ResultInput {
  const from = inputOf(id);
  const test = { ...from.test, ...change.test };
  const rows = [...from.figures];
  const figures = change.figures ? change.figures(rows) : rows;
  const until = change.until ?? from.report.settledUntil;
  const how = { now: from.now, ...change } as How;
  return {
    test,
    figures,
    report: reportFrom(reading(test, figures, until, how)),
    decided: test.watchFrom === null ? null : decidedOf(test, figures, until),
    apply: change.apply === undefined ? from.apply : change.apply,
    unit: change.unit ?? from.unit,
  };
}

const goalsOf = (id: number, change: Partial<TestRow['goals'][number]>): TestRow['goals'] =>
  inputOf(id).test.goals.map((g) => ({ ...g, ...change }));
const versionsOf = (
  id: number,
  change: Record<string, { droppedAt: string; dropCode: string }>,
): TestRow['versions'] => inputOf(id).test.versions.map((v) => ({ ...v, ...change[v.key] }));
const row = (
  goal: string,
  version: TotalRow['version'],
  n: number,
  hits: number,
  stage = 1,
): TotalRow => ({ goal, stage, version, n, sum: hits, squares: hits, hits });

describe('the 16 cases', () => {
  it.each(cases)('case $id: $about', ({ input, expected }) => {
    expect(told(input)).toBe(expected);
  });

  const reportable = cases.filter(({ input }) => input.test.goals[0]?.measure !== 'rate');
  it.each(reportable)('case $id describes a report that reportFrom gives', ({ id, input }) => {
    const counts = id === 11 ? [{ stage: 1, units: 200, counts: { a: 140, b: 60 } }] : [];
    const until = input.report.settledUntil;
    const how = { now: input.now, counts };
    expect(reportFrom(reading(input.test, input.figures, until, how))).toEqual(input.report);
    if (input.decided) {
      expect(decidedOf(input.test, input.figures, until)).toEqual(input.decided);
    }
  });
});

/** The exact sentence of each code of `expected`, as `input` is told. */
function says(input: ResultInput, expected: Record<string, string>): void {
  const lines = resultText(input);
  const found = Object.keys(expected).map((code) => [
    code,
    plain(
      lines
        .filter((line) => line.code === code)
        .map((line) => line.text)
        .join(' '),
    ),
  ]);
  expect(Object.fromEntries(found)).toEqual(expected);
}

/** The codes of what is done or asked, and what follows the reasons. */
const ending = (input: ResultInput): string[] =>
  codes(input).filter((code) => code.startsWith('done.'));

const watching = {
  state: 'watching',
  outcome: null,
  outcomeCode: null,
  endedAt: null,
  // How long the last look of the watch holds: an hour, not the length of the watch.
  watchedUntil: '2026-06-21T01:00:00.000Z',
} as const;

describe('a winner that came into use', () => {
  it('is watched after staff put it into use, and does worse', () => {
    const input = vary(10, { test: watching, apply: { by: 'staff', undone: false } });
    expect(ending(input)).toEqual(['done.appliedStaff', 'done.watching', 'done.watchWorse']);
    says(input, {
      'ran.watching':
        'The versions were compared for 20 days; version B has been in use and watched for 10 days since.',
      'done.appliedStaff': 'Staff put version B into use.',
      'done.watching': 'For 14 days it is watched beside version A, which can come back.',
      'done.watchWorse':
        'Since then it has done worse than version A. Because staff put it into use, it is not taken back by itself.',
    });
  });

  it('is watched after the platform put it into use, and does worse', () => {
    const input = vary(10, { test: watching, apply: { by: 'ai', undone: false } });
    expect(ending(input)).toEqual(['done.appliedAuto', 'done.watching', 'done.watchWorsePlain']);
    says(input, { 'done.watchWorsePlain': 'Since then it has done worse than version A.' });
  });

  it('is watched for as long as the rules watch it', () => {
    const at = (now: string) =>
      nextMove({
        state: 'watching',
        verdict: null,
        mode: 'staff_first',
        limitsComplete: true,
        applied: { by: 'staff', winner: 'b' },
        dropped: [],
        returnCode: null,
        refusals: [],
        off: false,
        now,
        since: '2026-06-21T00:00:00.000Z',
        offMs: 0,
      });
    expect(at('2026-07-04T23:59:59.999Z')).toEqual({ do: 'stay' });
    expect(at('2026-07-05T00:00:00.000Z')).toEqual({ do: 'end', as: 'applied' });
  });

  it('is told without a name when nobody knows who put it into use', () => {
    const input = vary(10, { test: watching, apply: null });
    says(input, { 'done.applied': 'Version B was put into use.' });
  });

  it('was taken back after the watch ended', () => {
    const input = vary(10, {
      test: { outcome: 'applied', outcomeCode: 'watched' },
      figures: (rows) => rows.filter((r) => r.stage === 1),
      apply: { by: 'staff', undone: true },
    });
    expect(ending(input)).toEqual([
      'done.appliedStaff',
      'done.watchEmpty',
      'done.stayed',
      'done.undone',
    ]);
    says(input, {
      'done.undone': 'Later it was taken back, and what was in use before came back.',
    });
  });

  it.each([
    [
      'price_floor:EUR',
      'done.returnedLimit',
      'A limit stopped it (price_floor:EUR), so version A came back.',
    ],
    [
      'broken_split',
      'done.returnedSplit',
      'While it was watched the versions were not given out in the shares asked for, so version A came back.',
    ],
    ['by_staff', 'done.returnedStaff', 'Staff took it back, and version A came back.'],
  ])('returned with the code %s', (outcomeCode, code, sentence) => {
    const input = vary(10, { test: { outcomeCode } });
    expect(ending(input)).toEqual(['done.appliedAuto', code]);
    says(input, { [code]: sentence });
  });

  it.each([
    ['by_staff', 'done.stoppedStaffWatched', 'Staff stopped the test, and version A came back.'],
    [
      'feature_off',
      'done.stoppedFeature',
      'The test was stopped because the workspace no longer has the feature for tests. Version A is in use.',
    ],
    [
      'undo_blocked',
      'done.stoppedBlocked',
      'Version B had to go back, but something else had been put into use by then. That was left as it is.',
    ],
    ['kind_said_so', 'done.stoppedOther', 'The test was stopped (kind_said_so).'],
    // Its own sentence says that the winner never came into use: not said of one that did.
    ['changed_since', 'done.stoppedOther', 'The test was stopped (changed_since).'],
  ])('stopped with the code %s while it was watched', (outcomeCode, code, sentence) => {
    const input = vary(10, { test: { outcome: 'stopped', outcomeCode } });
    expect(ending(input).at(-1)).toBe(code);
    says(input, { [code]: sentence });
  });

  it('was stopped before its winner came into use', () => {
    const test = { outcome: 'stopped', outcomeCode: 'changed_since' } as const;
    const input = vary(12, { test });
    expect(codes(input)).not.toContain('sure.winnerAmount');
    says(input, {
      'done.stoppedChanged':
        'Somebody changed what is in use while the test ran, so the test was stopped and its winner was not put into use.',
    });
  });

  it('had no result before the winner came into use', () => {
    const input = vary(10, {
      test: watching,
      figures: (rows) => rows.filter((r) => r.stage === 2),
      apply: { by: 'staff', undone: false },
    });
    says(input, {
      'counted.noneBefore': 'No result had come in before version B was put into use.',
    });
    expect(codes(input)).not.toContain('figure.text');
  });
});

describe('a test that is still open, or ended without a watch', () => {
  it('names a winner whose next step is not taken', () => {
    const input = vary(2, { test: { state: 'running', winner: null } });
    expect(ending(input)).toEqual(['done.winner']);
    says(input, {
      'done.winner': 'The test names version B the winner. The next step has not been taken yet.',
    });
  });

  it('waits for staff although later results changed the verdict', () => {
    const input = vary(2, {
      figures: (rows) => [
        ...rows,
        ...['revenue_60d', 'revenue_60d:uncut'].map((goal) => row(goal, 'b', 200, 0)),
      ],
    });
    expect(ending(input)).toEqual(['done.waitsNoLonger', 'done.waits']);
    expect(codes(input)).not.toContain('sure.winnerAmount');
    says(input, {
      'lead.isOfBehind':
        'In these results version B is €10.00 per person behind version A (38% of the €26.00 expected at the start).',
      'out.showsWorse': 'In these results version B did worse than version A.',
      'done.waitsNoLonger':
        'Results that came in later changed this: the test would not name version B the winner now.',
    });
  });

  it('was declined by staff', () => {
    const input = vary(12, { test: { outcomeCode: 'by_staff' } });
    expect(ending(input)).toEqual(['done.declinedStaff']);
    says(input, { 'done.declinedStaff': 'Staff decided to keep version A.' });
  });

  it('has no result yet', () => {
    const input = vary(1, { figures: () => [] });
    says(input, { 'counted.noneOpen': 'No result has come in yet.' });
    expect(codes(input)).not.toContain('figure.text');
  });

  it.each([
    ['person', '1 person for version A and 2 people for version B'],
    ['company', '1 company for version A and 2 companies for version B'],
    ['visitor', '1 visitor for version A and 2 visitors for version B'],
    ['case', '1 case for version A and 2 cases for version B'],
    ['try', '1 try for version A and 2 tries for version B'],
  ] as const)('counts one and two of the unit %s', (unit, list) => {
    const figures = () => [row('signed_up', 'a', 1, 0), row('signed_up', 'b', 2, 1)];
    says(vary(1, { figures, unit }), { 'counted.text': `Results counted: ${list}.` });
  });

  it('counts an amount that is no revenue', () => {
    const input = vary(2, {
      test: { goals: goalsOf(2, { key: 'order value' }) },
      figures: (rows) =>
        rows.map((r) => ({ ...r, goal: r.goal.replace('revenue_60d', 'order value') })),
    });
    says(input, {
      'figure.text':
        'Average of "order value" per person, counted up to €100.00 each: €26.00 for version A and €37.00 for version B.',
      'money.limitOther':
        'This counts each person up to €100.00. It does not show what happens above that amount.',
    });
  });

  it('has no share of its baseline where the second baseline is 0', () => {
    const input = vary(2, { test: { goals: goalsOf(2, { uncutBaseline: 0 }) } });
    says(input, {
      'money.uncutPlain':
        'Counted up to €400.00 each, version B is €26.00 per person ahead; how sure this second figure is, the test does not say.',
    });
  });

  it('has no second figure', () => {
    const input = vary(2, {
      test: { state: 'running', winner: null },
      figures: (rows) => rows.filter((r) => !r.goal.endsWith(':uncut')),
    });
    says(input, {
      'money.none':
        'The second figure, which counts more of the large amounts, is not there, and without it the test names no winner.',
    });
    expect(codes(input)).not.toContain('why.units');
  });

  it('is level with the second figure', () => {
    const input = vary(5, {
      figures: (rows) =>
        rows.map((r) =>
          r.goal.endsWith(':uncut') ? { ...r, sum: 16000, squares: 64000000, hits: 4 } : r,
        ),
    });
    says(input, {
      'money.uncutLevel':
        'Counted up to €400.00 each, version B and version A are level; how sure this second figure is, the test does not say.',
    });
  });

  it('waits only for the last results', () => {
    const input = vary(1, { now: '2026-12-01T00:00:00.000Z', waiting: 3 });
    says(input, {
      'why.results': 'Nobody new joins the test; the last results are still to come.',
    });
    expect(codes(input)).not.toContain('why.units');
  });

  it('had a forecast without a time', () => {
    const forecast = {
      daysFor20: null,
      daysFor50: null,
      codes: [],
      at: '2026-06-01T00:00:00.000Z',
    };
    says(vary(1, { test: { forecast } }), {
      'forecast.none':
        'At the start the forecast gave no time for a difference of 20%: it was more than 10 years, or there was too little to work it out from.',
    });
  });

  it('took a version out when its share was set to zero', () => {
    const versions = versionsOf(7, {
      b: { droppedAt: '2026-06-09T00:00:00.000Z', dropCode: 'shares' },
    });
    says(vary(7, { test: { versions } }), {
      'out.shares': 'Version B was taken out when its share was set to zero.',
    });
  });

  it('shows versions as worse that it has not taken out', () => {
    const input = vary(7, {
      test: {
        state: 'running',
        outcome: null,
        outcomeCode: null,
        endedAt: null,
        versions: inputOf(7).test.versions.map((v) => ({ ...v, droppedAt: null, dropCode: null })),
        stages: inputOf(7).test.stages.slice(0, 1),
      },
    });
    says(input, {
      'lead.isBehind': 'In these results version B is 19.0 percentage points behind version A.',
      'out.showsWorse': 'In these results version B did worse than version A.',
      'out.showsGuard':
        'In these results version C did worse than version A on a goal that can only stop a version: Share with "refunded" (less is better).',
    });
    expect(codes(input)).not.toContain('out.worse');
  });

  /** Case 6 with the challengers `keys` in the test and `out` taken out of it. */
  const same = (keys: ('b' | 'c' | 'd')[], out: ('b' | 'c' | 'd')[]): ResultInput => {
    const all = (['a', ...keys, ...out] as const).toSorted();
    const isOut = (key: TotalRow['version']) => (out as string[]).includes(key);
    return vary(6, {
      test: {
        versions: all.map((key) => ({
          key,
          ref: `ref-${key}`,
          content: null,
          droppedAt: isOut(key) ? '2026-06-20T00:00:00.000Z' : null,
          dropCode: isOut(key) ? 'shares' : null,
        })),
        stages: [
          {
            no: 1,
            from: '2026-06-01T00:00:00.000Z',
            shares: Object.fromEntries(all.map((key) => [key, 10000 / all.length])),
          },
        ],
      },
      figures: () => all.map((v) => row('signed_up', v, 5000, v === 'a' ? 2500 : 2520)),
    });
  };
  const noDifference =
    'of the 50.0% expected at the start. The test calls that no difference; it does not show that they are the same.';

  it('finds no difference for the one version still in it', () => {
    says(same(['c'], ['b']), {
      'why.sameLeft': `Version C and version A differ by less than 10% ${noDifference}`,
    });
  });

  it('finds no difference for the two versions still in it', () => {
    says(same(['b', 'c'], ['d']), {
      'why.sameLeft': `Versions B and C each differ from version A by less than 10% ${noDifference}`,
    });
  });
});

describe('a test where the rules of the engine for shares and amounts do not hold', () => {
  const byKind = { watchedBy: 'kind' } as const;

  it('calls two rates close, without the tolerance and the baseline of the goal', () => {
    const input = vary(15, {
      now: '2026-06-29T00:00:00.000Z',
      test: { state: 'running', winner: null },
      figures: () => [row('clicked', 'a', 5000, 1500), row('clicked', 'b', 5000, 1600)],
    });
    // 2 points apart: less than 10% of the 31% of both together, more than 10% of the 10% expected.
    expect(input.report.verdict).toBe('no_difference');
    says(input, {
      'why.same': '',
      'why.sameClose':
        'The versions are so close in these results that the test calls it no difference. That does not show that they are the same.',
    });
  });

  it('says how sure a worse rate is only for a test of at most 28 days', () => {
    const ended = { state: 'ended', winner: null, outcome: 'no_better', outcomeCode: 'no_better' };
    const worse = (maxDays: number) =>
      codes(
        vary(15, {
          test: {
            ...ended,
            maxDays,
            endedAt: '2026-06-15T00:00:00.000Z',
            versions: versionsOf(15, {
              b: { droppedAt: '2026-06-15T00:00:00.000Z', dropCode: 'worse:0' },
            }),
          } as Partial<TestRow>,
        }),
      );
    expect(worse(28)).toEqual(expect.arrayContaining(['out.worse', 'sure.worse']));
    expect(worse(90)).toContain('out.worse');
    expect(worse(90)).not.toContain('sure.worse');
  });

  it('says nothing on how sure a result is of a kind that watches itself', () => {
    const told = codes(vary(2, { test: byKind }));
    expect(told).toContain('lead.isOf');
    expect(told.filter((c) => c.startsWith('sure.') || c.startsWith('lead.range'))).toEqual([]);
    expect(codes(vary(6, { test: byKind }))).toContain('why.sameClose');
  });

  it('gives a kind that watches itself no length of the watch, limit or decision it did not name', () => {
    const watched = vary(10, { test: { ...watching, ...byKind }, apply: null });
    expect(codes(watched)).not.toContain('done.watching');
    const returned = vary(10, { test: { ...byKind, outcomeCode: 'kind_said_so' } });
    expect(ending(returned)).toEqual(['done.appliedAuto', 'done.returnedOther']);
    says(returned, { 'done.returnedOther': 'Version A came back (kind_said_so).' });
    const declined = vary(12, { test: { ...byKind, outcomeCode: 'kind_said_so' } });
    expect(ending(declined)).toEqual(['done.kept']);
  });
});

describe('what no sentence says', () => {
  const inputs = () => cases.map((c) => c.input);

  it('gives no chance that a version is better', () => {
    for (const input of inputs())
      expect(told(input)).not.toMatch(/(%|percent) (sure|certain)|chance that|probab/i);
    expect(JSON.stringify(en)).not.toMatch(/(%|percent) (sure|certain)|chance that|probab/i);
  });

  it('names no winner for a verdict that names none', () => {
    const naming = ['done.winner', 'done.waits', 'sure.winner', 'sure.winnerAmount'];
    for (const input of inputs()) {
      const source = input.decided ?? input.report;
      if (source.verdict === 'winner') continue;
      expect(codes(input).filter((c) => naming.includes(c))).toEqual([]);
    }
  });

  it.each(['a', 'b'] as const)('gives no lead while only version %s has results', (key) => {
    const input = vary(2, {
      test: { state: 'running', winner: null },
      figures: (rows) => rows.filter((r) => r.version === key),
    });
    // The rules answer one all the same: against the baseline, not against the other version.
    expect(input.report.leads.b?.units).toBe(200);
    const found = codes(input);
    expect(found).toContain('figure.text');
    expect(found).toContain('why.units');
    expect(found.filter((c) => c.startsWith('lead.') || c.startsWith('money.uncut'))).toEqual([]);
  });

  it('gives no lead for results of stages in which the versions were not both given out', () => {
    const [first] = inputOf(1).test.stages;
    const input = vary(1, {
      test: {
        stages: [
          { ...(first as TestRow['stages'][number]), shares: { a: 10000, b: 0 } },
          { no: 2, from: '2026-06-05T00:00:00.000Z', shares: { a: 5000, b: 5000 } },
        ],
      },
      figures: () => [row('signed_up', 'a', 100, 20), row('signed_up', 'b', 10, 5, 2)],
    });
    expect(input.report.leads.b?.units).toBe(10);
    expect(codes(input).filter((c) => c.startsWith('lead.'))).toEqual([]);
  });

  it('says money.hidden exactly when the second lead is below zero', () => {
    for (const c of cases) {
      const below = Object.values((c.input.decided ?? c.input.report).leads).some(
        (l) => l.enough && l.low > 0 && (l.uncutLead ?? 0) < 0,
      );
      expect([c.id, codes(c.input).includes('money.hidden')]).toEqual([c.id, below]);
    }
  });

  it('says money.same when both limits are equal, and then no second figure', () => {
    expect(codes(inputOf(12))).toContain('money.same');
    expect(codes(inputOf(12)).filter((c) => c.startsWith('money.uncut'))).toEqual([]);
  });

  it('says "before you decide" only while staff can decide', () => {
    expect(told(inputOf(3))).toContain('before you decide');
    for (const state of ['running', 'ended'] as const) {
      const input = inputOf(3);
      input.test.state = state;
      input.test.outcome = state === 'ended' ? 'declined' : null;
      input.test.outcomeCode = state === 'ended' ? 'by_staff' : null;
      expect(told(input)).not.toContain('before you decide');
    }
  });

  it('shows no figure of a broken test', () => {
    for (const change of [{}, { state: 'running', outcome: null, endedAt: null } as const]) {
      const input = inputOf(11);
      Object.assign(input.test, change);
      expect(codes(input).slice(0, 3)).toEqual([
        'tested',
        change.state ? 'ran.open' : 'ran.ended',
        'why.broken',
      ]);
      expect(codes(input)).toHaveLength(4);
      expect(told(input).replace(/for \d+ days/, '')).not.toMatch(/\d/);
    }
  });

  it('never reads an amount that is not 0 as 0', () => {
    const input = inputOf(2);
    const lead = input.report.leads.b as NonNullable<ResultInput['report']['leads']['b']>;
    Object.assign(lead, { lead: 0.2, low: -0.004, high: 0.4, uncutLead: -0.0004 });
    const text = told(input);
    expect(text).toContain('version B is €0.002 per person ahead');
    expect(text).toContain('between €0.00004 per person behind and €0.004 per person ahead');
    expect(text).toContain('version B is €0.000004 per person behind (0.0000');
    expect(text).not.toMatch(/€0(\.0+)? |(?<![\d.])0(\.0+)?%/);
  });

  it.each([
    ['HUF', 'HUF 2,600', 'HUF 10,000'],
    ['JPY', '¥2,600', '¥10,000'],
    ['KWD', 'KWD 2.600', 'KWD 10.000'],
  ])('gives %s its own decimals', (currency, mean, cap) => {
    // The same minor units: what they are worth depends on the currency's decimals alone.
    const input = vary(2, { test: { goals: goalsOf(2, { currency }) } });
    expect(told(input)).toContain(`counted up to ${cap} each: ${mean} for version A`);
  });
});

describe('the filling', () => {
  it('prints a name and a goal as they are, marks and braces too', () => {
    const input = inputOf(7);
    input.test.name = '{{others}} "x" <b>';
    const guard = input.test.goals[1] as TestRow['goals'][number];
    guard.key = '{{key}} $& {{';
    const text = told(input);
    expect(text).toContain('Test "{{others}} "x" <b>": version A');
    expect(text).toContain('Share with "{{key}} $& {{" (less is better)');
  });

  it('refuses a value that is missing or not asked for', () => {
    expect(() => fillText('done.waits', {}, 'en')).toThrow('done.waits');
    expect(() => fillText('done.kept', { key: 'B' }, 'en')).toThrow('done.kept');
    expect(() => fillText('done.nothing', {}, 'en')).toThrow('done.nothing');
  });

  it('gives English for a language it does not know', () => {
    const input = inputOf(2);
    for (const lang of ['de', 'xx-YY', 'not a tag', '__proto__']) {
      expect(told(input, lang)).toBe(told(input));
    }
  });

  it('counts months by the form of the number', () => {
    // A forecast is told in months above 90 days only, so one month is reached here alone.
    expect(fillCounted('time.months', 1, { n: '1' }, 'en')).toBe('1 month');
  });

  it('throws in a software test', () => {
    const input = inputOf(2);
    input.test.winner = null;
    input.report.winner = 'b';
    expect(() => resultText(input)).toThrow('winner');
  });

  it('says in use that it cannot tell, and reports the code alone', async () => {
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SENTRY_DSN', 'https://key@example.invalid/1');
    const sent: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      sent.push(String(init?.body));
      return new Response();
    });
    const input = inputOf(2);
    input.test.name = 'A name nobody may report';
    input.test.winner = null;
    expect(resultText(input)).toEqual([
      {
        code: 'done.unknown',
        text: 'This result cannot be put into words here. The code of the fault is winner.',
      },
    ]);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toContain('experiments result text: winner cannot be told');
    expect(sent[0]).not.toContain('nobody may report');
  });
});

/** Every leaf of the catalogue; the two forms of a plural are each one. */
function leaves(node: object, path = ''): string[] {
  return Object.entries(node).flatMap(([name, value]) =>
    typeof value === 'string' ? [`${path}${name}`] : leaves(value as object, `${path}${name}.`),
  );
}

it('has a case for every key of the catalogue', () => {
  // Stays the last case of the file: it looks at what the cases above have filled.
  expect(leaves(en).filter((key) => !reached.has(key))).toEqual([]);
});
